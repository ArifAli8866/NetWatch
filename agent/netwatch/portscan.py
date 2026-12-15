"""TCP port scanning. Uses Nmap when available; otherwise a built-in Python
connect scanner so no external tool is required (works on Windows too)."""

from __future__ import annotations

import ipaddress
import logging
import shutil
import socket
import subprocess
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

from . import netinfo
from . import platform as plat

log = logging.getLogger("netwatch.portscan")

# Common TCP ports + service names for the built-in (no-nmap) scanner.
COMMON_PORTS: dict[int, str] = {
    21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "domain", 80: "http", 110: "pop3",
    111: "rpcbind", 135: "msrpc", 139: "netbios-ssn", 143: "imap", 443: "https", 445: "microsoft-ds",
    465: "smtps", 587: "submission", 631: "ipp", 993: "imaps", 995: "pop3s", 1433: "ms-sql",
    1723: "pptp", 1883: "mqtt", 2049: "nfs", 3000: "http-alt", 3306: "mysql", 3389: "ms-wbt-server",
    5000: "upnp", 5432: "postgresql", 5900: "vnc", 6379: "redis", 8000: "http-alt", 8080: "http-proxy",
    8443: "https-alt", 8888: "http-alt", 9000: "http-alt", 9100: "jetdirect", 27017: "mongodb",
}


def nmap_available() -> bool:
    return shutil.which("nmap") is not None


HTTP_BANNER_PORTS = {80, 8080, 8000, 3000}


def _read_banner(sock: socket.socket, port: int, timeout: float) -> str | None:
    http = port in HTTP_BANNER_PORTS
    data = bytearray()
    deadline = time.monotonic() + timeout
    try:
        if http:
            sock.sendall(b"HEAD / HTTP/1.0\r\n\r\n")
        while len(data) < 256:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            sock.settimeout(remaining)
            chunk = sock.recv(256 - len(data))
            if not chunk:
                break
            data.extend(chunk)
            if (http and b"\r\n\r\n" in data) or (not http and b"\n" in data):
                break
    except OSError:
        pass  # A silent or disconnected service is still an open port.

    # Repeated NUL bytes in the first line indicate binary framing (e.g. MySQL).
    # Check before stripping controls, which could turn a packet length into text.
    if not http and b"\x00\x00" in data.partition(b"\n")[0]:
        return None
    lines = bytes(data).decode("utf-8", errors="ignore").split("\n")
    banner = lines[0]
    if http:
        banner = ""
        for line in lines[1:]:
            if not line.strip():
                break
            name, _, value = line.partition(":")
            if name.lower() == "server":
                banner = value
                break
    return "".join(char for char in banner if char.isprintable()).strip()[:60] or None


def grab_banner(ip: str, port: int, timeout: float = 1.0) -> str | None:
    """Connect to a TCP service and return its greeting or HTTP Server header."""
    try:
        with socket.create_connection((ip, port), timeout) as sock:
            return _read_banner(sock, port, timeout)
    except OSError:
        return None


def _valid_ip(ip: str) -> str:
    if not isinstance(ip, str) or ip.startswith("-"):
        raise ValueError("invalid IP address")
    return str(ipaddress.ip_address(ip))


def _py_scan(ip: str, ports: list[int], timeout: float = 0.6) -> list[dict]:
    """Pure-Python TCP connect scan (cross-platform, no tools needed)."""
    ip = _valid_ip(ip)

    def check(port: int) -> dict | None:
        try:
            with socket.create_connection((ip, port), timeout) as sock:
                banner = _read_banner(sock, port, timeout)
        except OSError:
            return None
        service = COMMON_PORTS.get(port)
        if banner:
            service = f"{service} · {banner}" if service else banner
        return {"port": port, "protocol": "tcp", "service": service, "state": "open"}

    with ThreadPoolExecutor(max_workers=100) as ex:
        return [r for r in ex.map(check, ports) if r]


def _nmap_scan(ip: str, top_ports: int, timeout: int) -> list[dict]:
    ip = _valid_ip(ip)
    scan_type = "-sS" if netinfo.is_root() else "-sT"
    cmd = ["nmap", scan_type, "-Pn", "-T4", "--top-ports", str(top_ports), "--open", "-oX", "-", ip]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, **plat._NO_WINDOW).stdout
    except (OSError, subprocess.SubprocessError) as exc:
        log.warning("nmap scan failed for %s: %s", ip, exc)
        return []
    ports: list[dict] = []
    try:
        root = ET.fromstring(out)
    except ET.ParseError:
        log.warning("could not parse nmap output for %s", ip)
        return ports
    for p in root.iter("port"):
        state = p.find("state")
        if state is None or state.get("state") != "open":
            continue
        svc = p.find("service")
        port_num = int(p.get("portid", 0))
        service = svc.get("name") if svc is not None else None
        banner = grab_banner(ip, port_num, timeout=0.6) if port_num else None
        if banner:
            service = f"{service} · {banner}" if service else banner
        ports.append({
            "port": port_num,
            "protocol": p.get("protocol", "tcp"),
            "service": service,
            "state": "open",
        })
    return ports


UDP_PROBES: dict[int, tuple[str, bytes]] = {
    53: (
        "dns",
        b"\xab\xcd\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\x01",
    ),
    123: (
        "ntp",
        b"\x1b" + bytes(47),
    ),
    137: (
        "netbios-ns",
        b"\xab\xce\x00\x00\x00\x01\x00\x00\x00\x00\x00\x00\x20CK"
        + b"A" * 30
        + b"\x00\x00\x21\x00\x01",
    ),
    1900: (
        "ssdp",
        b"M-SEARCH * HTTP/1.1\r\n"
        b"HOST: 239.255.255.250:1900\r\n"
        b'MAN: "ssdp:discover"\r\n'
        b"MX: 1\r\n"
        b"ST: ssdp:all\r\n"
        b"\r\n",
    ),
    5353: (
        "mdns",
        b"\x00\x00\x00\x00\x00\x01\x00\x00\x00\x00\x00\x00"
        b"\x09_services\x07_dns-sd\x04_udp\x05local\x00\x00\x0c\x00\x01",
    ),
}


def _udp_reply_service(service: str, reply: bytes, transaction_id: bytes) -> str | None:
    """Identify a plausible service reply and sanitize an optional SSDP banner."""
    if service in {"dns", "mdns", "netbios-ns"}:
        # These protocols have a 12-byte header with a transaction ID and QR bit.
        if len(reply) < 12 or reply[:2] != transaction_id or not reply[2] & 0x80:
            return None
        return service
    if service == "ntp":
        if len(reply) >= 48 and reply[0] & 7 == 4:
            return service
        return None
    if service == "ssdp":
        headers = reply.partition(b"\r\n\r\n")[0].split(b"\r\n")
        status = headers[0].split()
        if status[:2] != [b"HTTP/1.1", b"200"]:
            return None
        for line in headers[1:]:
            name, _, value = line.partition(b":")
            if name.lower() == b"server":
                banner = value.decode("utf-8", errors="ignore")
                banner = "".join(c for c in banner if c.isprintable()).strip()[:60]
                if banner:
                    return f"{service} · {banner}"
        return service
    return None


def udp_probe(ip: str, port: int, timeout: float = 1.0) -> dict | None:
    """Send one UDP service probe and return an open-port record on a valid reply."""
    ip = _valid_ip(ip)
    probe = UDP_PROBES.get(port)
    if probe is None:
        return None
    service, payload = probe
    family = socket.AF_INET6 if ipaddress.ip_address(ip).version == 6 else socket.AF_INET
    try:
        with socket.socket(family, socket.SOCK_DGRAM) as sock:
            sock.settimeout(timeout)
            sock.sendto(payload, (ip, port))
            reply, _ = sock.recvfrom(2048)
    except OSError:
        return None
    matched = _udp_reply_service(service, reply, payload[:2])
    if matched is None:
        return None
    return {"port": port, "protocol": "udp", "service": matched, "state": "open"}


def scan(ip: str, top_ports: int = 100, timeout: int = 180) -> list[dict]:
    """Scan common TCP ports and UDP services of one host and return open ones."""
    ip = _valid_ip(ip)
    results = _nmap_scan(ip, top_ports, timeout) if nmap_available() else _py_scan(ip, sorted(COMMON_PORTS))
    if UDP_PROBES:
        with ThreadPoolExecutor(max_workers=len(UDP_PROBES)) as ex:
            udp_results = [r for r in ex.map(lambda port: udp_probe(ip, port), sorted(UDP_PROBES)) if r]
        results.extend(udp_results)
    return results
