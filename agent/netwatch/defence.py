"""Defence actions: firewall blocking and gateway ARP pinning.

Blocking uses the native firewall of the agent's OS:
  * Linux   - iptables, in a dedicated NETWATCH chain hooked into INPUT and FORWARD
  * Windows - Windows Defender Firewall rules named "NetWatch block <ip>" (netsh)
"""

from __future__ import annotations

import ipaddress
import logging
import re
import subprocess
import threading

from . import netinfo
from . import platform as plat

log = logging.getLogger("netwatch.defence")
CHAIN = "NETWATCH"
WIN_RULE_PREFIX = "NetWatch block "
_MAC_RE = re.compile(r"([0-9a-f]{2}:){5}[0-9a-f]{2}")


def _run(cmd: list[str]) -> subprocess.CompletedProcess:
    log.debug("run: %s", " ".join(cmd))
    return subprocess.run(cmd, capture_output=True, text=True, timeout=15, **plat._NO_WINDOW)


def _require_admin():
    if not plat.is_admin():
        if plat.IS_WINDOWS:
            raise PermissionError("the agent must run as Administrator to change Windows Firewall rules")
        raise PermissionError("the agent must run as root (sudo) to change firewall or ARP settings")


def _require_linux(feature: str):
    if not plat.IS_LINUX:
        raise NotImplementedError(f"{feature} is only supported when the agent runs on Linux")


def _valid_ip(ip: str) -> str:
    addr = ipaddress.IPv4Address(ip)  # raises ValueError for anything that is not IPv4
    if addr.is_loopback or addr.is_unspecified or addr.is_multicast or addr.is_link_local or str(addr) == "255.255.255.255":
        raise ValueError(f"refusing to target reserved/loopback IP {ip}")
    return str(addr)


_blocked_lock = threading.Lock()
_blocked_macs: dict[str, str] = {}


# ---------------------------------------------------------------- Linux (iptables)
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
    if mac and _MAC_RE.fullmatch(mac):
        rules.append(["-m", "mac", "--mac-source", mac, "-j", "DROP"])
    return rules


def _linux_block(ip: str, mac: str | None) -> dict:
    _ensure_chain()
    added = 0
    for rule in _rules_for(ip, mac):
        if _run(["iptables", "-C", CHAIN, *rule]).returncode != 0:
            r = _run(["iptables", "-A", CHAIN, *rule])
            if r.returncode != 0:
                raise RuntimeError(r.stderr.strip())
            added += 1
    if mac and _MAC_RE.fullmatch(mac):
        with _blocked_lock:
            _blocked_macs[ip] = mac
    return {"message": f"Dropping all traffic from {ip}" + (f" / {mac}" if mac else ""), "rules_added": added}


def _linux_unblock(ip: str, mac: str | None) -> dict:
    removed = 0
    with _blocked_lock:
        mac = mac or _blocked_macs.pop(ip, None)
        _blocked_macs.pop(ip, None)
    # remove every rule in our chain that mentions the IP (and its MAC rule if known)
    for rule in _rules_for(ip, mac):
        while _run(["iptables", "-D", CHAIN, *rule]).returncode == 0:
            removed += 1
    out = _run(["iptables", "-S", CHAIN]).stdout
    for line in out.splitlines():
        if f"-s {ip}/32" in line and line.startswith("-A "):
            _run(["iptables", "-D", *line.split()[1:]])
            removed += 1
    return {"message": f"Unblocked {ip}", "rules_removed": removed}


# ---------------------------------------------------------------- Windows (netsh advfirewall)
def _win_rule_name(ip: str) -> str:
    return f"{WIN_RULE_PREFIX}{ip}"


def _win_rule_exists(name: str, direction: str) -> bool:
    # netsh exits with 0 when at least one rule matches, 1 when "No rules match".
    return _run(["netsh", "advfirewall", "firewall", "show", "rule", f"name={name}", f"dir={direction}"]).returncode == 0


def _win_block(ip: str, mac: str | None) -> dict:
    name = _win_rule_name(ip)
    added = 0
    for direction in ("in", "out"):
        if _win_rule_exists(name, direction):
            continue
        r = _run([
            "netsh", "advfirewall", "firewall", "add", "rule",
            f"name={name}", f"dir={direction}", "action=block", f"remoteip={ip}", "enable=yes", "profile=any",
        ])
        if r.returncode != 0:
            raise RuntimeError((r.stdout or r.stderr).strip() or "netsh add rule failed")
        added += 1
    msg = f"Windows Firewall is blocking all traffic to and from {ip}"
    if mac:
        msg += " (MAC filtering is not available in Windows Firewall; blocked by IP)"
    return {"message": msg, "rules_added": added}


def _win_unblock(ip: str) -> dict:
    name = _win_rule_name(ip)
    r = _run(["netsh", "advfirewall", "firewall", "delete", "rule", f"name={name}"])
    # "Deleted 2 rule(s)." — netsh exits non-zero when nothing matched, which is fine.
    m = re.search(r"(\d+)", r.stdout or "")
    removed = int(m.group(1)) if r.returncode == 0 and m else 0
    return {"message": f"Unblocked {ip}", "rules_removed": removed}


def _win_blocked_ips(output: str) -> list[str]:
    """Pull the blocked IPs out of `netsh advfirewall firewall show rule name=all`."""
    pattern = re.escape(WIN_RULE_PREFIX) + r"(\d{1,3}(?:\.\d{1,3}){3})"
    return sorted(set(re.findall(pattern, output)), key=lambda ip: ipaddress.ip_address(ip))


# ---------------------------------------------------------------- public API
def block(ip: str, mac: str | None = None) -> dict:
    """Drop all traffic from `ip` (and `mac` on Linux) using the OS firewall."""
    _require_admin()
    ip = _valid_ip(ip)
    mac = mac.lower() if mac else None
    if plat.IS_WINDOWS:
        return _win_block(ip, mac)
    _require_linux("Firewall blocking")
    return _linux_block(ip, mac)


def unblock(ip: str, mac: str | None = None) -> dict:
    """Remove every NetWatch rule for `ip`."""
    _require_admin()
    ip = _valid_ip(ip)
    if plat.IS_WINDOWS:
        return _win_unblock(ip)
    _require_linux("Firewall blocking")
    return _linux_unblock(ip, mac.lower() if mac else None)


def blocked_ips() -> list[str]:
    """IPs currently blocked by NetWatch rules (empty without admin rights)."""
    if not plat.is_admin():
        return []
    if plat.IS_WINDOWS:
        return _win_blocked_ips(_run(["netsh", "advfirewall", "firewall", "show", "rule", "name=all"]).stdout)
    if not plat.IS_LINUX:
        return []
    return re.findall(r"-s (\d+\.\d+\.\d+\.\d+)/32", _run(["iptables", "-S", CHAIN]).stdout)


def _valid_iface(iface: str) -> str:
    if not iface or any(c.isspace() for c in iface) or iface.startswith("-"):
        raise ValueError("invalid interface name")
    return iface


def arp_protect(gateway_ip: str, iface: str, known_mac: str | None = None) -> dict:
    """Pin a permanent (static) ARP entry for the gateway."""
    _require_admin()
    _require_linux("Gateway ARP protection")
    gateway_ip = _valid_ip(gateway_ip)
    iface = _valid_iface(iface)
    mac = known_mac.lower() if known_mac else netinfo.neighbours(iface).get(gateway_ip)
    if mac and not _MAC_RE.fullmatch(mac):
        raise ValueError("invalid MAC address")
    if not mac:
        subprocess.run(["ping", "-c", "1", "-W", "1", gateway_ip], capture_output=True, timeout=10, **plat._NO_WINDOW)
        mac = netinfo.neighbours(iface).get(gateway_ip)
    if not mac or not _MAC_RE.fullmatch(mac):
        raise RuntimeError(f"could not resolve the MAC address of {gateway_ip}")
    r = _run(["ip", "neigh", "replace", gateway_ip, "lladdr", mac, "dev", iface, "nud", "permanent"])
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip())
    return {"message": f"Pinned {gateway_ip} -> {mac} on {iface}", "mac": mac}


def arp_unprotect(gateway_ip: str, iface: str) -> dict:
    _require_admin()
    _require_linux("Gateway ARP protection")
    gateway_ip = _valid_ip(gateway_ip)
    iface = _valid_iface(iface)
    _run(["ip", "neigh", "del", gateway_ip, "dev", iface])
    subprocess.run(["ping", "-c", "1", "-W", "1", gateway_ip], capture_output=True, timeout=10, **plat._NO_WINDOW)
    return {"message": f"Removed static ARP entry for {gateway_ip}"}
