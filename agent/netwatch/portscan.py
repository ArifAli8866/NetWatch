"""TCP port scanning with Nmap (SYN scan as root, connect scan otherwise)."""

from __future__ import annotations

import logging
import shutil
import subprocess
import xml.etree.ElementTree as ET

from . import netinfo

log = logging.getLogger("netwatch.portscan")


def nmap_available() -> bool:
    return shutil.which("nmap") is not None


def scan(ip: str, top_ports: int = 100, timeout: int = 180) -> list[dict]:
    """Scan the most common TCP ports of one host and return the open ones."""
    if not nmap_available():
        raise RuntimeError("nmap is not installed")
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
