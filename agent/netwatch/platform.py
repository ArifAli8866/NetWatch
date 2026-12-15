"""Cross-platform helpers so the agent runs on Linux, Windows and macOS.

Packet capture and attack detection are Linux-only. Firewall blocking works on
Linux (iptables) and Windows (Windows Defender Firewall via netsh). Core
monitoring — discovery, latency, port scans and bandwidth — works everywhere
through the helpers here.
"""

from __future__ import annotations

import ipaddress
import os
import re
import socket
import subprocess
import sys

IS_WINDOWS = sys.platform.startswith("win")
IS_MAC = sys.platform == "darwin"
IS_LINUX = sys.platform.startswith("linux")

# Hide the console window for every subprocess on Windows.
_NO_WINDOW = {"creationflags": 0x08000000} if IS_WINDOWS else {}


def is_admin() -> bool:
    """True when the agent may change firewall rules: root on Linux/macOS,
    an elevated ("Run as administrator") process on Windows."""
    if IS_WINDOWS:
        try:
            import ctypes

            return bool(ctypes.windll.shell32.IsUserAnAdmin())  # type: ignore[attr-defined]
        except (AttributeError, OSError):
            return False
    return hasattr(os, "geteuid") and os.geteuid() == 0


def run(cmd: list[str], timeout: float = 10) -> str:
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, **_NO_WINDOW)
        return (r.stdout or "") + (f"\n{r.stderr}" if r.stderr else "")
    except (OSError, subprocess.SubprocessError):
        return ""


def ping_args(host: str, count: int = 1, interval: float = 0.2, timeout: float = 1.0) -> list[str]:
    """Build a platform-correct `ping` command line."""
    if IS_WINDOWS:
        # -n count, -w per-reply timeout in ms. No sub-second interval control.
        return ["ping", "-n", str(count), "-w", str(int(timeout * 1000)), host]
    if IS_MAC:
        # macOS: -W timeout is in ms, -i interval, -c count, -n numeric.
        return ["ping", "-n", "-c", str(count), "-i", str(max(0.1, interval)), "-W", str(int(timeout * 1000)), host]
    # Linux: -W timeout is in seconds.
    return ["ping", "-n", "-c", str(count), "-i", str(max(0.1, interval)), "-W", str(int(max(1, timeout))), host]


def parse_ping(output: str, sent_hint: int) -> tuple[list[float], int, int]:
    """Return (rtts, sent, received) from ping output on any platform."""
    rtts = [float(x) for x in re.findall(r"time[=<]\s*([\d.]+)\s*ms", output)]
    if IS_WINDOWS:
        m = re.search(r"Sent = (\d+), Received = (\d+)", output)
        if m:
            return rtts, int(m.group(1)), int(m.group(2))
        # "time<1ms" replies still count as received
        return rtts, sent_hint, len(rtts)
    m = re.search(r"(\d+) packets transmitted, (\d+) (?:packets )?received", output)
    if m:
        return rtts, int(m.group(1)), int(m.group(2))
    return rtts, sent_hint, len(rtts)


def ping_reachable(host: str, timeout: float = 1.0) -> bool:
    out = run(ping_args(host, count=1, timeout=timeout), timeout=timeout + 3)
    if not out:
        return False
    if IS_WINDOWS:
        # Windows prints "Reply from" even for "Destination host unreachable",
        # so require an actual round-trip time.
        return bool(re.search(r"time[=<]\s*[\d.]+\s*ms", out)) and "unreachable" not in out.lower()
    return "ttl=" in out.lower() or bool(re.search(r"time[=<]\s*[\d.]+\s*ms", out))


_MAC_RE = re.compile(r"([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}")


# Linux neighbour states that mean "this entry is unusable": no MAC was learned.
_LINUX_DEAD_STATES = {"FAILED", "INCOMPLETE"}


def arp_states() -> dict[str, tuple[str, str]]:
    """Return {ip: (mac, state)} from the OS ARP/neighbour table.

    Linux (``ip -4 neigh show``) gives the kernel's real neighbour state: REACHABLE (confirmed
    in the last ~30 s), STALE (not confirmed for a while: the device may have left), DELAY /
    PROBE (being re-checked right now), PERMANENT, NOARP. FAILED and INCOMPLETE entries are
    skipped because they hold no MAC.
    macOS (``arp -an``) and Windows (``arp -a``) only say whether an entry is static or learned,
    so their state is "STATIC" or "DYNAMIC".
    MACs are lowercase aa:bb:cc:dd:ee:ff.
    """
    states: dict[str, tuple[str, str]] = {}
    if IS_WINDOWS:
        out = run(["arp", "-a"])
        for line in out.splitlines():
            m = re.match(r"\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F-]{17})\s+(\w+)", line)
            if m:
                kind = "STATIC" if m.group(3).lower().startswith("stat") else "DYNAMIC"
                states[m.group(1)] = (m.group(2).replace("-", ":").lower(), kind)
    elif IS_MAC:
        out = run(["arp", "-an"])
        for line in out.splitlines():
            m = re.search(r"\((\d+\.\d+\.\d+\.\d+)\) at ([0-9a-f:]{1,17})", line)
            if m and _MAC_RE.fullmatch(_pad_mac(m.group(2))):
                kind = "STATIC" if "permanent" in line else "DYNAMIC"
                states[m.group(1)] = (_pad_mac(m.group(2)), kind)
    else:  # Linux
        out = run(["ip", "-4", "neigh", "show"])
        for line in out.splitlines():
            m = re.match(r"(\S+) .*lladdr ([0-9a-fA-F:]{17})\b.*?(\S+)\s*$", line)
            if not m:
                continue  # no MAC: FAILED / INCOMPLETE entries look like "ip dev eth0  FAILED"
            state = m.group(3).upper()  # last word; skips flags such as "router" before it
            if state not in _LINUX_DEAD_STATES:
                states[m.group(1)] = (m.group(2).lower(), state)
    return states


def arp_table() -> dict[str, str]:
    """Return {ip: mac} from the OS ARP/neighbour table (arp_states() without the states)."""
    return {ip: mac for ip, (mac, _state) in arp_states().items()}


def _pad_mac(mac: str) -> str:
    """macOS prints '0:bb:c:...' without leading zeros; normalise to aa:bb:cc:dd:ee:ff."""
    parts = mac.split(":")
    if len(parts) == 6:
        return ":".join(p.rjust(2, "0").lower() for p in parts)
    return mac.lower()


def default_gateway() -> str | None:
    if IS_WINDOWS:
        out = run(["ipconfig"])
        lines = out.splitlines()
        for i, line in enumerate(lines):
            if "Default Gateway" not in line:
                continue
            m = re.search(r"(\d+\.\d+\.\d+\.\d+)", line.split(":", 1)[-1])
            if m:
                return m.group(1)
            for cont in lines[i + 1 :]:
                if not cont.strip() or ":" in cont:
                    break
                m = re.search(r"(\d+\.\d+\.\d+\.\d+)", cont)
                if m:
                    return m.group(1)
        return None
    if IS_MAC:
        m = re.search(r"gateway:\s*(\d+\.\d+\.\d+\.\d+)", run(["route", "-n", "get", "default"]))
        return m.group(1) if m else None
    m = re.search(r"default via (\S+)", run(["ip", "-4", "route", "show", "default"]))
    return m.group(1) if m else None


def primary_ip() -> str | None:
    """The local IP used to reach the internet, or the first active LAN IPv4 address."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except OSError:
        pass
    finally:
        s.close()
    try:
        import psutil

        stats = psutil.net_if_stats()
        for name, addrs in psutil.net_if_addrs().items():
            if name in stats and not stats[name].isup:
                continue
            for a in addrs:
                if a.family != socket.AF_INET:
                    continue
                try:
                    addr = ipaddress.IPv4Address(a.address)
                except ValueError:
                    continue
                if not addr.is_loopback and not addr.is_link_local and not addr.is_unspecified:
                    return a.address
    except Exception:  # noqa: BLE001
        pass
    return None


def network_for_ip(ip: str) -> tuple[ipaddress.IPv4Network | None, str | None, str | None]:
    """Return (network, iface_name, mac) for the interface that holds `ip`, via psutil."""
    import psutil

    addrs = psutil.net_if_addrs()
    for name, al in addrs.items():
        ipv4 = next((a for a in al if a.family == socket.AF_INET and a.address == ip), None)
        if not ipv4:
            continue
        mac = next((a.address.lower() for a in al if a.family == psutil.AF_LINK and a.address), None)
        try:
            net = ipaddress.ip_network(f"{ip}/{ipv4.netmask}", strict=False) if ipv4.netmask else None
        except ValueError:
            net = None
        return net, name, mac
    return None, None, None
