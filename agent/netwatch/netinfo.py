"""Local interface, gateway and subnet detection; MAC vendor (OUI) lookup."""

from __future__ import annotations

import ipaddress
import logging
import os
import re
import socket
import subprocess
from functools import lru_cache

import psutil

log = logging.getLogger("netwatch.netinfo")


def is_root() -> bool:
    return hasattr(os, "geteuid") and os.geteuid() == 0


def default_route() -> tuple[str | None, str | None]:
    """Return (gateway_ip, iface) of the default IPv4 route."""
    try:
        out = subprocess.run(["ip", "-4", "route", "show", "default"], capture_output=True, text=True, timeout=5).stdout
        m = re.search(r"default via (\S+) dev (\S+)", out)
        if m:
            return m.group(1), m.group(2)
    except (OSError, subprocess.SubprocessError):
        pass
    return None, None


def iface_network(iface: str) -> tuple[str | None, ipaddress.IPv4Network | None, str | None]:
    """Return (own_ip, network, own_mac) for an interface."""
    own_ip = net = mac = None
    for a in psutil.net_if_addrs().get(iface, []):
        if a.family == socket.AF_INET and a.netmask:
            own_ip = a.address
            net = ipaddress.ip_network(f"{a.address}/{a.netmask}", strict=False)
        elif a.family == psutil.AF_LINK:
            mac = a.address.lower()
    return own_ip, net, mac


def neighbours(iface: str | None = None) -> dict[str, str]:
    """Kernel ARP table: ip -> mac (only resolved entries)."""
    cmd = ["ip", "-4", "neigh", "show"] + (["dev", iface] if iface else [])
    table: dict[str, str] = {}
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=5).stdout
        for line in out.splitlines():
            m = re.match(r"(\S+) .*lladdr ([0-9a-f:]{17}) (\S+)", line)
            if m and m.group(3) not in ("FAILED", "INCOMPLETE"):
                table[m.group(1)] = m.group(2).lower()
    except (OSError, subprocess.SubprocessError):
        pass
    return table


@lru_cache(maxsize=1)
def _oui_db() -> dict[str, str]:
    db: dict[str, str] = {}
    for path in ("/usr/share/nmap/nmap-mac-prefixes", "/usr/local/share/nmap/nmap-mac-prefixes"):
        if os.path.exists(path):
            with open(path, encoding="utf-8", errors="replace") as f:
                for line in f:
                    if line.startswith("#") or len(line) < 8:
                        continue
                    prefix, _, vendor = line.strip().partition(" ")
                    if len(prefix) == 6:
                        db[prefix.upper()] = vendor
            log.debug("loaded %d OUI prefixes from %s", len(db), path)
            break
    if not db:
        # Minimal fallback when nmap's database is not installed.
        db.update({
            "B827EB": "Raspberry Pi Foundation", "DCA632": "Raspberry Pi Trading", "E45F01": "Raspberry Pi Trading",
            "080027": "Oracle VirtualBox", "525400": "QEMU virtual NIC", "000C29": "VMware", "005056": "VMware",
            "00155D": "Microsoft Hyper-V",
        })
    return db


def vendor_for(mac: str) -> str | None:
    mac = mac.lower()
    first = int(mac[:2], 16)
    if first & 0x02:
        return "Private (randomised MAC)"
    return _oui_db().get(mac.replace(":", "")[:6].upper())


_host_cache: dict[str, str | None] = {}


def hostname_for(ip: str) -> str | None:
    """Reverse DNS (PTR) lookup, cached."""
    if ip in _host_cache:
        return _host_cache[ip]
    name = None
    try:
        name = socket.gethostbyaddr(ip)[0]
        if name == ip:
            name = None
    except (socket.herror, socket.gaierror, OSError):
        pass
    _host_cache[ip] = name
    return name
