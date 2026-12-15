"""Reliable network checks: ping, TCP port, HTTP, DNS and SSL expiry.

Every check takes a ``timeout`` and a ``retries`` option and returns the
same result dict, so the monitoring engine and the alerts can treat all
checks alike::

    {
        "check": "ping" | "port" | "http" | "dns" | "ssl",
        "target": "what was checked",
        "status": "up" | "warning" | "down" | "error",
        "response_time_ms": float or None,
        "message": "readable summary, or the reason it failed",
        "attempts": number of tries made (0 if the input was invalid),
        "details": {...},  # extras for that check, may be empty
    }

``down`` is reported only after every attempt (1 + retries) has failed.
``error`` means the input was invalid, so nothing was run. ``warning`` is
used by the SSL check when the certificate expires soon. A check never
raises for a bad or unreachable target.
"""

from __future__ import annotations

import ipaddress
import logging
import re
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable

from . import platform as plat

log = logging.getLogger("netwatch.checks")

DEFAULT_TIMEOUT = 5.0  # seconds per attempt
DEFAULT_RETRIES = 2  # extra attempts after the first one
DEFAULT_DELAY = 0.5  # seconds to wait between attempts
SSL_WARN_DAYS = 14
MAX_TIMEOUT = 120.0
MAX_RETRIES = 10

_LABEL_RE = re.compile(r"^[A-Za-z0-9_]([A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?$")
_UNKNOWN_HOST_RE = re.compile(
    r"unknown host|could not find host|name or service not known"
    r"|temporary failure in name resolution|cannot resolve",
    re.IGNORECASE,
)

# (status, response time in ms, message, details) from one good attempt
Outcome = tuple[str, float, str, dict]


class InvalidTarget(ValueError):
    """The host, port, URL or option given to a check is not valid."""


class CheckFailed(Exception):
    """One attempt failed. The message is already readable."""


# --------------------------------------------------------------------------
# Input validation
# --------------------------------------------------------------------------

def validate_host(host: Any) -> str:
    """Return a cleaned host name or IP address, or raise InvalidTarget."""
    if not isinstance(host, str) or not host.strip():
        raise InvalidTarget("host is empty")
    host = host.strip()
    if len(host) > 253:
        raise InvalidTarget("host name is longer than 253 characters")
    if "%" in host:
        raise InvalidTarget(f"'{host}' is not a valid host name or IP")
    try:
        ipaddress.ip_address(host)
        return host
    except ValueError:
        pass
    if re.fullmatch(r"[0-9.]+", host):
        raise InvalidTarget(f"'{host}' is not a valid IP address")
    labels = host.rstrip(".").split(".")
    if not all(_LABEL_RE.match(label) for label in labels):
        raise InvalidTarget(f"'{host}' is not a valid host name or IP")
    return host


def validate_port(port: Any) -> int:
    """Return the port as an int in 1-65535, or raise InvalidTarget."""
    if isinstance(port, bool):
        raise InvalidTarget("port must be a number")
    try:
        number = port if isinstance(port, int) else int(str(port).strip())
    except ValueError:
        raise InvalidTarget(f"port '{port}' is not a number") from None
    if not 1 <= number <= 65535:
        raise InvalidTarget(f"port {number} is out of range (1-65535)")
    return number


def validate_url(url: Any) -> str:
    """Return a cleaned http(s) URL, or raise InvalidTarget."""
    if not isinstance(url, str) or not url.strip():
        raise InvalidTarget("URL is empty")
    url = url.strip()
    if re.search(r"\s", url):
        raise InvalidTarget("URL must not contain spaces")
    try:
        parts = urllib.parse.urlsplit(url)
        port = parts.port
    except ValueError:
        raise InvalidTarget(f"'{url}' is not a valid URL") from None
    if parts.scheme not in ("http", "https"):
        raise InvalidTarget("URL must start with http:// or https://")
    if not parts.hostname:
        raise InvalidTarget("URL has no host name")
    validate_host(parts.hostname)
    if port is not None:
        validate_port(port)
    return url


def _options(timeout: Any, retries: Any, delay: Any):
    """Validate the options shared by every check."""
    import math

    try:
        timeout, delay = float(timeout), float(delay)
    except (TypeError, ValueError):
        raise InvalidTarget("timeout and delay must be numbers") from None
    if not math.isfinite(timeout) or not 0 < timeout <= MAX_TIMEOUT:
        raise InvalidTarget(
            f"timeout must be above 0 and at most {MAX_TIMEOUT:g} seconds"
        )
    if not math.isfinite(delay) or not 0 <= delay <= MAX_TIMEOUT:
        raise InvalidTarget("delay must be between 0 and 120 seconds")
    if (
        isinstance(retries, bool)
        or not isinstance(retries, int)
        or not 0 <= retries <= MAX_RETRIES
    ):
        raise InvalidTarget(
            f"retries must be a whole number from 0 to {MAX_RETRIES}"
        )
    return timeout, retries, delay


# --------------------------------------------------------------------------
# Shared machinery
# --------------------------------------------------------------------------

def describe_error(exc: BaseException) -> str:
    """Turn an exception into a short, readable message (no traceback)."""
    if isinstance(exc, CheckFailed):
        return str(exc)
    if isinstance(exc, urllib.error.HTTPError):
        return f"HTTP {exc.code} {exc.reason}"
    if isinstance(exc, urllib.error.URLError):
        if isinstance(exc.reason, BaseException):
            return describe_error(exc.reason)
        return f"connection failed: {exc.reason}"
    if isinstance(exc, ssl.SSLCertVerificationError):
        why = (getattr(exc, "verify_message", None)
               or getattr(exc, "reason", None) or exc)
        return f"SSL certificate problem: {why}"
    if isinstance(exc, ssl.SSLError):
        return f"SSL error: {getattr(exc, 'reason', None) or exc}"
    if isinstance(exc, socket.gaierror):
        return "DNS lookup failed (the name could not be resolved)"
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return str(exc) or "timed out"
    if isinstance(exc, ConnectionRefusedError):
        return "connection refused"
    if isinstance(exc, ConnectionResetError):
        return "connection reset by the remote host"
    if isinstance(exc, OSError):
        return f"network error: {exc.strerror or exc}"
    return f"unexpected error ({type(exc).__name__})"


def _result(check, target, status, ms, message, attempts, details=None):
    return {
        "check": check,
        "target": target,
        "status": status,
        "response_time_ms": None if ms is None else round(ms, 1),
        "message": message,
        "attempts": attempts,
        "details": details or {},
    }


def _invalid(check: str, target: Any, exc: InvalidTarget) -> dict:
    log.warning("%s check rejected %r: %s", check, target, exc)
    return _result(check, str(target), "error", None,
                   f"invalid input: {exc}", 0)


def _elapsed_ms(start: float) -> float:
    return (time.perf_counter() - start) * 1000


def _run(check: str, target: str, attempt: Callable[[], Outcome],
         retries: int, delay: float) -> dict:
    """Run ``attempt`` up to 1 + retries times; DOWN only if all fail."""
    tries = retries + 1
    reason = "check did not run"
    for number in range(1, tries + 1):
        try:
            status, ms, message, details = attempt()
        except Exception as exc:  # a check must never crash the agent
            reason = describe_error(exc)
            log.warning("%s %s: attempt %d/%d failed: %s",
                        check, target, number, tries, reason)
            if not isinstance(exc, (OSError, CheckFailed)):
                log.error("%s %s: unexpected error", check, target,
                          exc_info=True)
            if number < tries:
                time.sleep(delay)
            continue
        return _result(check, target, status, ms, message, number, details)
    return _result(check, target, "down", None, reason, tries)


def _call_with_timeout(fn: Callable[[], Any], timeout: float) -> Any:
    """Run a blocking call in a helper thread and stop waiting at timeout."""
    box: dict[str, Any] = {}

    def worker() -> None:
        try:
            box["value"] = fn()
        except Exception as exc:
            box["error"] = exc

    thread = threading.Thread(target=worker, daemon=True)
    thread.start()
    thread.join(timeout)
    if thread.is_alive():
        raise TimeoutError(f"no answer within {timeout:g} seconds")
    if "error" in box:
        raise box["error"]
    return box["value"]


# --------------------------------------------------------------------------
# Network helpers (the only functions that touch the network; tests mock them)
# --------------------------------------------------------------------------

def _ping_once(host: str, timeout: float) -> float:
    """Send one echo request and return the round-trip time in ms."""
    out = plat.run(plat.ping_args(host, count=1, timeout=timeout),
                   timeout=timeout + 3)
    rtts, _sent, received = plat.parse_ping(out, 1)
    if received and rtts:
        return rtts[0]
    if _UNKNOWN_HOST_RE.search(out):
        raise socket.gaierror("unknown host")
    raise CheckFailed(
        "no reply (host is down, unreachable or blocks ping)"
    )


def _connect(host: str, port: int, timeout: float) -> None:
    with socket.create_connection((host, port), timeout):
        pass


def _http_get(url: str, timeout: float) -> tuple[int, str]:
    request = urllib.request.Request(
        url, headers={"User-Agent": "netwatch-agent/1.0"}
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, response.reason


def _resolve(host: str, timeout: float) -> list[str]:
    infos = _call_with_timeout(
        lambda: socket.getaddrinfo(host, None), timeout
    )
    addresses: list[str] = []
    for info in infos:
        if info[4][0] not in addresses:
            addresses.append(info[4][0])
    return addresses


def _fetch_certificate(host: str, port: int, timeout: float) -> dict:
    context = ssl.create_default_context()
    with socket.create_connection((host, port), timeout) as sock:
        with context.wrap_socket(sock, server_hostname=host) as tls:
            return tls.getpeercert() or {}


# --------------------------------------------------------------------------
# The checks
# --------------------------------------------------------------------------

def check_ping(host: str, timeout: float = DEFAULT_TIMEOUT,
               retries: int = DEFAULT_RETRIES,
               delay: float = DEFAULT_DELAY) -> dict:
    """ICMP echo check. DOWN only after every attempt got no reply."""
    try:
        host = validate_host(host)
        timeout, retries, delay = _options(timeout, retries, delay)
    except InvalidTarget as exc:
        return _invalid("ping", host, exc)

    def attempt() -> Outcome:
        ms = _ping_once(host, timeout)
        return "up", ms, f"{host} replied in {ms:.1f} ms", {}

    return _run("ping", host, attempt, retries, delay)


def check_port(host: str, port: Any, timeout: float = DEFAULT_TIMEOUT,
               retries: int = DEFAULT_RETRIES,
               delay: float = DEFAULT_DELAY) -> dict:
    """TCP connect check: is ``port`` on ``host`` accepting connections?"""
    target = f"{host}:{port}"
    try:
        host = validate_host(host)
        port = validate_port(port)
        timeout, retries, delay = _options(timeout, retries, delay)
    except InvalidTarget as exc:
        return _invalid("port", target, exc)

    def attempt() -> Outcome:
        start = time.perf_counter()
        _connect(host, port, timeout)
        return "up", _elapsed_ms(start), f"port {port} is open", {}

    return _run("port", f"{host}:{port}", attempt, retries, delay)


def check_http(url: str, timeout: float = DEFAULT_TIMEOUT,
               retries: int = DEFAULT_RETRIES,
               delay: float = DEFAULT_DELAY) -> dict:
    """HTTP probe: UP for a 2xx/3xx answer, DOWN for 4xx/5xx or no answer."""
    try:
        url = validate_url(url)
        timeout, retries, delay = _options(timeout, retries, delay)
    except InvalidTarget as exc:
        return _invalid("http", url, exc)

    def attempt() -> Outcome:
        start = time.perf_counter()
        code, reason = _http_get(url, timeout)
        ms = _elapsed_ms(start)
        if code >= 400:
            raise CheckFailed(f"HTTP {code} {reason}")
        return "up", ms, f"HTTP {code} {reason}", {"status_code": code}

    return _run("http", url, attempt, retries, delay)


def check_dns(host: str, timeout: float = DEFAULT_TIMEOUT,
              retries: int = DEFAULT_RETRIES,
              delay: float = DEFAULT_DELAY) -> dict:
    """DNS lookup: resolve ``host`` and report the IPs and the time taken."""
    try:
        host = validate_host(host)
        timeout, retries, delay = _options(timeout, retries, delay)
    except InvalidTarget as exc:
        return _invalid("dns", host, exc)

    def attempt() -> Outcome:
        start = time.perf_counter()
        addresses = _resolve(host, timeout)
        ms = _elapsed_ms(start)
        if not addresses:
            raise CheckFailed("the name resolved to no addresses")
        message = f"{host} resolves to {', '.join(addresses)}"
        return "up", ms, message, {"addresses": addresses}

    return _run("dns", host, attempt, retries, delay)


def _days_left(cert: dict) -> tuple[int, str]:
    """Return (whole days until expiry, expiry date) from a certificate."""
    not_after = cert.get("notAfter")
    if not not_after:
        raise CheckFailed("the server sent no certificate expiry date")
    try:
        expires = ssl.cert_time_to_seconds(not_after)
    except ValueError:
        raise CheckFailed(f"unreadable expiry date '{not_after}'") from None
    day = datetime.fromtimestamp(expires, timezone.utc).strftime("%Y-%m-%d")
    return int((expires - time.time()) // 86400), day


def _days(count: int) -> str:
    return f"{count} day" if abs(count) == 1 else f"{count} days"


def check_ssl(host: str, port: Any = 443, timeout: float = DEFAULT_TIMEOUT,
              retries: int = DEFAULT_RETRIES, delay: float = DEFAULT_DELAY,
              warn_days: int = SSL_WARN_DAYS) -> dict:
    """SSL certificate check: days left, WARNING when under ``warn_days``."""
    target = f"{host}:{port}"
    try:
        host = validate_host(host)
        port = validate_port(port)
        timeout, retries, delay = _options(timeout, retries, delay)
        if (isinstance(warn_days, bool) or not isinstance(warn_days, int)
                or warn_days < 0):
            raise InvalidTarget("warn_days must be a whole number, 0 or more")
    except InvalidTarget as exc:
        return _invalid("ssl", target, exc)

    def attempt() -> Outcome:
        start = time.perf_counter()
        cert = _fetch_certificate(host, port, timeout)
        ms = _elapsed_ms(start)
        days, day = _days_left(cert)
        details = {"days_remaining": days, "expires": day}
        if days < warn_days:
            message = (f"certificate expires in {_days(days)} ({day}), "
                       f"under the {warn_days}-day limit")
            return "warning", ms, message, details
        return "up", ms, f"certificate valid for {_days(days)} ({day})", \
            details

    return _run("ssl", f"{host}:{port}", attempt, retries, delay)
