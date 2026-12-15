"""Local interface, gateway and subnet detection; MAC vendor (OUI) lookup."""

from __future__ import annotations

import ipaddress
import logging
import os
import secrets
import socket
import struct
import threading
from functools import lru_cache

import psutil

from . import platform as plat

log = logging.getLogger("netwatch.netinfo")


def is_root() -> bool:
    return hasattr(os, "geteuid") and os.geteuid() == 0


def default_route() -> tuple[str | None, str | None]:
    """Return (gateway_ip, iface) of the default IPv4 route, cross-platform."""
    gw = plat.default_gateway()
    iface = None
    ip = plat.primary_ip()
    if ip:
        _, iface, _ = plat.network_for_ip(ip)
    if not iface and gw:
        try:
            gw_addr = ipaddress.IPv4Address(gw)
            for name, addrs in psutil.net_if_addrs().items():
                for a in addrs:
                    if a.family == socket.AF_INET and a.netmask:
                        net = ipaddress.ip_network(f"{a.address}/{a.netmask}", strict=False)
                        if gw_addr in net:
                            return gw, name
        except ValueError:
            pass
    return gw, iface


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
    """OS ARP/neighbour table: ip -> mac (cross-platform)."""
    return plat.arp_table()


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
        # Fallback when nmap's database is not installed (e.g. Windows/macOS without nmap).
        db.update(_FALLBACK_OUIS)
    return db


# Common LAN device prefixes, copied from nmap's nmap-mac-prefixes (vendor names as nmap spells them).
_FALLBACK_OUIS: dict[str, str] = {
    # Virtual machines and single-board computers
    "B827EB": "Raspberry Pi Foundation", "DCA632": "Raspberry Pi Trading", "E45F01": "Raspberry Pi Trading",
    "080027": "Oracle VirtualBox", "525400": "QEMU virtual NIC", "000C29": "VMware", "005056": "VMware",
    "00155D": "Microsoft Hyper-V",
    # Phones, laptops and PCs
    **dict.fromkeys(["000393", "3C0754", "A4B197", "F0DBF8", "28CFE9", "AC87A3", "D0817A"], "Apple"),
    **dict.fromkeys(["0000F0", "001247", "001E7D", "04BA8D", "2CAE2B", "70CE8C", "8C71F8"], "Samsung Electronics"),
    **dict.fromkeys(["0012F0", "001B21", "7C7A91", "A0369F"], "Intel Corporate"),
    **dict.fromkeys(["001A11", "3C5AB4", "F4F5D8", "F4F5E8"], "Google"),
    **dict.fromkeys(["001422", "B8AC6F", "D4BED9", "F48E38", "F8B156", "F8BC12"], "Dell"),
    # Routers and network chips
    **dict.fromkeys(["000AEB", "001478", "50C7BF", "98DAC4", "C46E1F", "EC086B"], "TP-Link Technologies"),
    **dict.fromkeys(["000C6E", "1C872C", "2C56DC", "50465D", "AC220B"], "ASUSTek Computer"),
    "00E04C": "Realtek Semiconductor",
    # IoT (ESP8266 / ESP32 boards, smart plugs, bulbs)
    **dict.fromkeys(["240AC4", "30AEA4", "3C71BF", "84F3EB", "A4CF12", "ECFABC"], "Espressif"),
}


def vendor_for(mac: str) -> str | None:
    if not mac:
        return None
    clean = mac.strip().lower().replace(":", "").replace("-", "")
    if len(clean) < 6:
        return None
    try:
        first = int(clean[:2], 16)
    except ValueError:
        return None
    if first & 0x02:
        return "Private (randomised MAC)"
    return _oui_db().get(clean[:6].upper())


_host_lock = threading.Lock()
_host_cache: dict[str, str | None] = {}


def _clean_name(raw: str) -> str | None:
    """Make a received hostname safe to show: drop '.local.', keep printable characters, max 128."""
    name = raw.strip().rstrip(".")
    if name.lower().endswith(".local"):
        name = name[: -len(".local")]
    name = "".join(ch for ch in name if ch.isprintable()).strip()[:128]
    return name or None


def _read_dns_name(data: bytes, offset: int) -> tuple[str, int]:
    """Read a DNS name starting at offset. Follows compression pointers (0xC0).

    Returns (name, offset just after the name in the original position).
    Raises ValueError on a malformed name (out of bounds, pointer loop, bad label).
    """
    labels: list[str] = []
    end = None  # where parsing continues after the first pointer
    jumps = 0
    while True:
        if offset >= len(data):
            raise ValueError("name runs past the end of the packet")
        length = data[offset]
        if length == 0:
            offset += 1
            break
        if length & 0xC0 == 0xC0:  # compression pointer: the rest of the name is elsewhere
            if offset + 1 >= len(data):
                raise ValueError("truncated pointer")
            jumps += 1
            if jumps > 16:
                raise ValueError("pointer loop")
            if end is None:
                end = offset + 2
            offset = ((length & 0x3F) << 8) | data[offset + 1]
            continue
        if length & 0xC0:
            raise ValueError("bad label type")
        label = data[offset + 1 : offset + 1 + length]
        if len(label) != length:
            raise ValueError("truncated label")
        labels.append(label.decode("utf-8", errors="replace"))
        offset += 1 + length
    return ".".join(labels), (end if end is not None else offset)


def _udp_query(ip: str, port: int, packet: bytes, timeout: float) -> bytes | None:
    """Send one UDP packet and return the first reply that comes back from that IP, or None."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.settimeout(timeout)
        try:
            s.sendto(packet, (ip, port))
            while True:
                data, addr = s.recvfrom(4096)
                if addr[0] == ip:
                    return data
        except OSError:  # timeout, refused (ICMP port unreachable), network down
            return None


def _is_ipv4(ip: str) -> bool:
    try:
        ipaddress.IPv4Address(ip)
        return True
    except ValueError:
        return False


def _mdns_name(ip: str, timeout: float = 0.4, port: int = 5353) -> str | None:
    """Ask the device itself for its name with a unicast mDNS PTR query (UDP 5353).

    Phones, Macs, printers and many IoT devices run mDNS (Bonjour/Avahi) and answer
    "who is <reversed-ip>.in-addr.arpa?" with "<name>.local". Because we send from a normal
    (non-5353) port, the device replies straight back to us ("legacy unicast", RFC 6762 6.7).
    No root needed. ``port`` exists only so tests can use a local fake responder.
    """
    if not _is_ipv4(ip):
        return None
    txid = secrets.randbelow(0x10000)
    qname = ".".join(reversed(ip.split("."))) + ".in-addr.arpa"
    question = b"".join(bytes([len(p)]) + p.encode() for p in qname.split(".")) + b"\x00"
    packet = struct.pack("!HHHHHH", txid, 0, 1, 0, 0, 0) + question + struct.pack("!HH", 12, 1)  # PTR, IN
    data = _udp_query(ip, port, packet, timeout)
    if not data or len(data) < 12:
        return None
    try:
        rid, flags, qd, an, _ns, _ar = struct.unpack("!HHHHHH", data[:12])
        if rid != txid or not flags & 0x8000:  # must be a response to our query
            return None
        offset = 12
        for _ in range(qd):  # skip the echoed question(s)
            _, offset = _read_dns_name(data, offset)
            offset += 4
        for _ in range(an):
            _, offset = _read_dns_name(data, offset)
            if offset + 10 > len(data):
                return None
            rtype, _rclass, _ttl, rdlen = struct.unpack("!HHIH", data[offset : offset + 10])
            offset += 10
            if offset + rdlen > len(data):
                return None
            if rtype == 12:  # PTR: the answer holds the hostname
                name, _ = _read_dns_name(data, offset)
                return _clean_name(name)
            offset += rdlen
    except (ValueError, struct.error):
        return None
    return None


def _netbios_name(ip: str, timeout: float = 0.4, port: int = 137) -> str | None:
    """Ask a Windows PC (or Samba box) for its computer name with a NetBIOS Node Status query (UDP 137).

    The request is the same "NBSTAT *" (type 0x21) packet as portscan.UDP_PROBES[137].
    The reply lists the names the machine has registered; the workstation name is the
    first *unique* name (group flag 0x8000 not set) with suffix 0x00. No root needed.
    ``port`` exists only so tests can use a local fake responder.
    """
    if not _is_ipv4(ip):
        return None
    txid = secrets.randbelow(0x10000)
    packet = (
        struct.pack("!HHHHHH", txid, 0, 1, 0, 0, 0)
        + b"\x20CK" + b"A" * 30 + b"\x00"  # encoded name "*" padded with zeros
        + struct.pack("!HH", 0x21, 1)  # NBSTAT, IN
    )
    data = _udp_query(ip, port, packet, timeout)
    if not data or len(data) < 12:
        return None
    try:
        rid, flags, qd, an, _ns, _ar = struct.unpack("!HHHHHH", data[:12])
        if rid != txid or not flags & 0x8000 or an < 1:
            return None
        offset = 12
        for _ in range(qd):
            _, offset = _read_dns_name(data, offset)
            offset += 4
        _, offset = _read_dns_name(data, offset)  # answer name (the encoded "*")
        rtype, _rclass, _ttl, rdlen = struct.unpack("!HHIH", data[offset : offset + 10])
        offset += 10
        if rtype != 0x21 or offset + rdlen > len(data) or rdlen < 1:
            return None
        count = data[offset]
        offset += 1
        for _ in range(count):
            entry = data[offset : offset + 18]
            if len(entry) < 18:
                return None
            offset += 18
            raw, suffix = entry[:15], entry[15]
            (nflags,) = struct.unpack("!H", entry[16:18])
            if nflags & 0x8000 or suffix != 0x00:  # group name, or not the workstation service
                continue
            name = raw.decode("ascii", errors="replace").strip()
            if name and all(32 <= ord(ch) < 127 for ch in name):
                return name[:128]
    except (ValueError, struct.error):
        return None
    return None


def cached_hostname(ip: str) -> str | None:
    """The hostname already found for this IP, or None. Never sends any packets."""
    with _host_lock:
        return _host_cache.get(ip)


def invalidate_hostname(ip: str) -> None:
    """Forget the cached hostname of this IP, e.g. because DHCP gave the IP to another device."""
    with _host_lock:
        _host_cache.pop(ip, None)


def hostname_for(ip: str) -> str | None:
    """Hostname of a LAN device, cached. Tries, in order:

    1. the cache;
    2. reverse DNS (PTR) via the system resolver; works where the router runs local DNS;
    3. unicast mDNS (UDP 5353): phones, Macs, Linux with Avahi, printers, many IoT devices;
    4. NetBIOS Node Status (UDP 137): Windows PCs and Samba servers.

    Only found names are cached, so a device that gets a name later is tried again.
    """
    with _host_lock:
        if ip in _host_cache:
            return _host_cache[ip]
    name = None
    try:
        name = socket.gethostbyaddr(ip)[0]
        if name == ip:
            name = None
    except (socket.herror, socket.gaierror, OSError):
        pass
    if name is None:
        name = _mdns_name(ip)
    if name is None:
        name = _netbios_name(ip)
    if name is not None:
        with _host_lock:
            if len(_host_cache) >= 2048:
                _host_cache.clear()
            _host_cache[ip] = name
    return name
