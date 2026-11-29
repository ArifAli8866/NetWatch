"""TCP port scanning. Uses Nmap when available; otherwise a built-in Python
connect scanner so no external tool is required (works on Windows too)."""

from __future__ import annotations

import logging
import shutil
import socket
import subprocess
import time
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

from . import netinfo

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


def _py_scan(ip: str, ports: list[int], timeout: float = 0.6) -> list[dict]:
    """Pure-Python TCP connect scan (cross-platform, no tools needed)."""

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
    scan_type = "-sS" if netinfo.is_root() else "-sT"
    cmd = ["nmap", scan_type, "-Pn", "-T4", "--top-ports", str(top_ports), "--open", "-oX", "-", ip]
    out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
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
        ports.append({
            "port": int(p.get("portid", 0)),
            "protocol": p.get("protocol", "tcp"),
            "service": svc.get("name") if svc is not None else None,
            "state": "open",
        })
    return ports


def scan(ip: str, top_ports: int = 100, timeout: int = 180) -> list[dict]:
    """Scan common TCP ports of one host and return the open ones."""
    if nmap_available():
        return _nmap_scan(ip, top_ports, timeout)
    return _py_scan(ip, sorted(COMMON_PORTS))
