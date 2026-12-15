"""Load and validate the monitoring configuration (a JSON file).

Example::

    {
      "interval": 60,
      "alert_cooldown": 300,
      "failure_threshold": 1,
      "devices": [
        {"name": "Router", "type": "ping", "host": "192.168.1.1"},
        {"name": "Web", "type": "http", "url": "https://example.com",
         "interval": 30},
        {"name": "SSH", "type": "port", "host": "192.168.1.10", "port": 22}
      ]
    }
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import checks

CHECK_TYPES = ("ping", "port", "http", "dns", "ssl")
DEFAULT_INTERVAL = 60.0  # seconds between polls of a device
DEFAULT_COOLDOWN = 300.0  # seconds between repeat DOWN alerts
MIN_INTERVAL = 1.0

_TOP_KEYS = {"interval", "alert_cooldown", "failure_threshold",
             "timeout", "retries", "devices"}
_DEVICE_KEYS = {"name", "type", "host", "url", "port", "interval",
                "timeout", "retries", "warn_days"}
# Which fields each check type needs.
_REQUIRED = {"ping": ("host",), "port": ("host", "port"),
             "http": ("url",), "dns": ("host",), "ssl": ("host",)}


class ConfigError(ValueError):
    """The monitoring configuration is missing or invalid."""


@dataclass(frozen=True)
class Device:
    """One thing to monitor, with its resolved settings."""

    name: str
    type: str
    host: str | None = None
    url: str | None = None
    port: int | None = None
    interval: float = DEFAULT_INTERVAL
    timeout: float = checks.DEFAULT_TIMEOUT
    retries: int = checks.DEFAULT_RETRIES
    warn_days: int = checks.SSL_WARN_DAYS

    @property
    def target(self) -> str:
        """What is being checked, for display."""
        if self.type == "http":
            return self.url or ""
        if self.type in ("port", "ssl"):
            return f"{self.host}:{self.port}"
        return self.host or ""


@dataclass
class MonitorConfig:
    devices: list[Device]
    interval: float = DEFAULT_INTERVAL
    alert_cooldown: float = DEFAULT_COOLDOWN
    failure_threshold: int = 1


def _number(value: Any, label: str, minimum: float,
            maximum: float | None = None) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ConfigError(f"{label} must be a number")
    num = float(value)
    if not math.isfinite(num) or num < minimum:
        raise ConfigError(f"{label} must be at least {minimum:g}")
    if maximum is not None and num > maximum:
        raise ConfigError(f"{label} must be at most {maximum:g}")
    return num


def _whole(value: Any, label: str, minimum: int,
           maximum: int | None = None) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ConfigError(f"{label} must be a whole number")
    if value < minimum:
        raise ConfigError(f"{label} must be at least {minimum}")
    if maximum is not None and value > maximum:
        raise ConfigError(f"{label} must be at most {maximum}")
    return value


def _parse_device(raw: Any, index: int, defaults: dict) -> Device:
    if not isinstance(raw, dict):
        raise ConfigError(f"device #{index} must be an object")
    name = raw.get("name")
    if not isinstance(name, str) or not name.strip():
        raise ConfigError(f"device #{index} needs a non-empty 'name'")
    name = name.strip()
    label = f"device '{name}'"
    unknown = set(raw) - _DEVICE_KEYS
    if unknown:
        raise ConfigError(f"{label}: unknown option(s) "
                          f"{', '.join(sorted(unknown))}")
    kind = raw.get("type")
    if kind not in CHECK_TYPES:
        raise ConfigError(f"{label}: 'type' must be one of "
                          f"{', '.join(CHECK_TYPES)}")
    for key in _REQUIRED[kind]:
        if key not in raw:
            raise ConfigError(f"{label}: a {kind} check needs '{key}'")
    try:
        host = checks.validate_host(raw["host"]) if "host" in raw else None
        url = checks.validate_url(raw["url"]) if "url" in raw else None
        port = None
        if kind == "ssl":
            port = checks.validate_port(raw.get("port", 443))
        elif "port" in raw:
            port = checks.validate_port(raw["port"])
    except checks.InvalidTarget as exc:
        raise ConfigError(f"{label}: {exc}") from None
    return Device(
        name=name, type=kind, host=host, url=url, port=port,
        interval=_number(raw.get("interval", defaults["interval"]),
                         f"{label}: interval", MIN_INTERVAL),
        timeout=_number(raw.get("timeout", defaults["timeout"]),
                        f"{label}: timeout", 0.1, checks.MAX_TIMEOUT),
        retries=_whole(raw.get("retries", defaults["retries"]),
                       f"{label}: retries", 0, checks.MAX_RETRIES),
        warn_days=_whole(raw.get("warn_days", checks.SSL_WARN_DAYS),
                         f"{label}: warn_days", 0),
    )


def parse_config(data: Any, interval: float | None = None,
                 cooldown: float | None = None,
                 failures: int | None = None) -> MonitorConfig:
    """Validate a decoded config. The arguments override the file."""
    if not isinstance(data, dict):
        raise ConfigError("the config must be a JSON object")
    unknown = set(data) - _TOP_KEYS
    if unknown:
        raise ConfigError(f"unknown option(s) {', '.join(sorted(unknown))}")
    base = interval if interval is not None else data.get(
        "interval", DEFAULT_INTERVAL)
    defaults = {
        "interval": _number(base, "interval", MIN_INTERVAL),
        "timeout": data.get("timeout", checks.DEFAULT_TIMEOUT),
        "retries": data.get("retries", checks.DEFAULT_RETRIES),
    }
    cool = cooldown if cooldown is not None else data.get(
        "alert_cooldown", DEFAULT_COOLDOWN)
    need = failures if failures is not None else data.get(
        "failure_threshold", 1)
    raw_devices = data.get("devices")
    if not isinstance(raw_devices, list) or not raw_devices:
        raise ConfigError("'devices' must be a list with at least one device")
    devices = [_parse_device(raw, i, defaults)
               for i, raw in enumerate(raw_devices, start=1)]
    names = [d.name.lower() for d in devices]
    for name in names:
        if names.count(name) > 1:
            raise ConfigError(f"device name '{name}' is used twice")
    return MonitorConfig(
        devices=devices,
        interval=defaults["interval"],
        alert_cooldown=_number(cool, "alert_cooldown", 0),
        failure_threshold=_whole(need, "failure_threshold", 1),
    )


def load_config(path: str | Path, interval: float | None = None,
                cooldown: float | None = None,
                failures: int | None = None) -> MonitorConfig:
    """Read and validate a config file, or raise ConfigError."""
    try:
        text = Path(path).read_text(encoding="utf-8-sig")
    except OSError as exc:
        raise ConfigError(
            f"cannot read '{path}': {exc.strerror or exc}") from None
    try:
        data = json.loads(text)
    except ValueError as exc:
        raise ConfigError(f"'{path}' is not valid JSON: {exc}") from None
    return parse_config(data, interval, cooldown, failures)
