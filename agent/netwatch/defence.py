"""Defence actions: firewall blocking (iptables) and gateway ARP pinning."""

from __future__ import annotations

import ipaddress
import logging
import re
import subprocess

from . import netinfo

log = logging.getLogger("netwatch.defence")
CHAIN = "NETWATCH"


def _run(cmd: list[str]) -> subprocess.CompletedProcess:
    log.debug("run: %s", " ".join(cmd))
    return subprocess.run(cmd, capture_output=True, text=True, timeout=15)


def _require_root():
    if not netinfo.is_root():
        raise PermissionError("the agent must run as root (sudo) to change firewall or ARP settings")


def _ensure_chain():
    """Create a dedicated NETWATCH chain and jump to it from INPUT and FORWARD."""
    if _run(["iptables", "-n", "-L", CHAIN]).returncode != 0:
        r = _run(["iptables", "-N", CHAIN])
        if r.returncode != 0:
            raise RuntimeError(r.stderr.strip() or "iptables -N failed")
    for parent in ("INPUT", "FORWARD"):
        if _run(["iptables", "-C", parent, "-j", CHAIN]).returncode != 0:
            _run(["iptables", "-I", parent, "1", "-j", CHAIN])


def _rules_for(ip: str, mac: str | None) -> list[list[str]]:
    rules = [["-s", ip, "-j", "DROP"]]
    if mac and re.fullmatch(r"([0-9a-f]{2}:){5}[0-9a-f]{2}", mac):
        rules.append(["-m", "mac", "--mac-source", mac, "-j", "DROP"])
    return rules


def block(ip: str, mac: str | None = None) -> dict:
    _require_root()
    ipaddress.ip_address(ip)  # validates
    _ensure_chain()
    added = 0
    for rule in _rules_for(ip, mac):
        if _run(["iptables", "-C", CHAIN, *rule]).returncode != 0:
            r = _run(["iptables", "-A", CHAIN, *rule])
            if r.returncode != 0:
                raise RuntimeError(r.stderr.strip())
            added += 1
    return {"message": f"Dropping all traffic from {ip}" + (f" / {mac}" if mac else ""), "rules_added": added}


def unblock(ip: str, mac: str | None = None) -> dict:
    _require_root()
    ipaddress.ip_address(ip)
    removed = 0
    # remove every rule in our chain that mentions the IP (and its MAC rule if given)
    for rule in _rules_for(ip, mac):
        while _run(["iptables", "-D", CHAIN, *rule]).returncode == 0:
            removed += 1
    out = _run(["iptables", "-S", CHAIN]).stdout
    for line in out.splitlines():
        if f"-s {ip}/32" in line and line.startswith("-A "):
            _run(["iptables", "-D", *line.split()[1:]])
            removed += 1
    return {"message": f"Unblocked {ip}", "rules_removed": removed}


def blocked_ips() -> list[str]:
    out = _run(["iptables", "-S", CHAIN]).stdout if netinfo.is_root() else ""
    return re.findall(r"-s (\d+\.\d+\.\d+\.\d+)/32", out)


def arp_protect(gateway_ip: str, iface: str, known_mac: str | None = None) -> dict:
    """Pin a permanent (static) ARP entry for the gateway."""
    _require_root()
    mac = known_mac or netinfo.neighbours(iface).get(gateway_ip)
    if not mac:
        subprocess.run(["ping", "-c", "1", "-W", "1", gateway_ip], capture_output=True)
        mac = netinfo.neighbours(iface).get(gateway_ip)
    if not mac:
        raise RuntimeError(f"could not resolve the MAC address of {gateway_ip}")
    r = _run(["ip", "neigh", "replace", gateway_ip, "lladdr", mac, "dev", iface, "nud", "permanent"])
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip())
    return {"message": f"Pinned {gateway_ip} -> {mac} on {iface}", "mac": mac}


def arp_unprotect(gateway_ip: str, iface: str) -> dict:
    _require_root()
    _run(["ip", "neigh", "del", gateway_ip, "dev", iface])
    subprocess.run(["ping", "-c", "1", "-W", "1", gateway_ip], capture_output=True)
    return {"message": f"Removed static ARP entry for {gateway_ip}"}
