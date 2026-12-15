"""Device discovery: ARP sweep (layer 2) plus ICMP ping sweep (layer 3)."""

from __future__ import annotations

import ipaddress
import logging
import re
from concurrent.futures import ThreadPoolExecutor

from . import netinfo
from . import platform as plat

log = logging.getLogger("netwatch.discovery")

_MAC_RE = re.compile(r"[0-9a-f]{2}(:[0-9a-f]{2}){5}")
# Placeholders an ARP table shows for neighbours that never answered: not real devices.
_PLACEHOLDER_MACS = {"00:00:00:00:00:00", "ff:ff:ff:ff:ff:ff"}


def normalise_mac(mac: str | None) -> str | None:
    """Return the MAC as lowercase aa:bb:cc:dd:ee:ff, or None if it is invalid or a placeholder.

    Accepts '-' as separator (Windows style). Rejects incomplete entries such as
    00:00:00:00:00:00 that the OS ARP table keeps for hosts that did not reply.
    """
    if not mac:
        return None
    mac = mac.strip().lower().replace("-", ":")
    if not _MAC_RE.fullmatch(mac) or mac in _PLACEHOLDER_MACS:
        return None
    return mac


def arp_sweep(network: ipaddress.IPv4Network, iface: str, timeout: float = 2.0) -> dict[str, str]:
    """Broadcast an ARP who-has for every address; returns ip -> mac. Needs root."""
    from scapy.all import ARP, Ether, srp  # imported lazily: slow import

    ans, _ = srp(
        Ether(dst="ff:ff:ff:ff:ff:ff") / ARP(pdst=str(network)),
        iface=iface,
        timeout=timeout,
        retry=1,
        verbose=False,
    )
    return {rcv.psrc: rcv.hwsrc.lower() for _, rcv in ans}


def _ping_once(ip: str) -> bool:
    return plat.ping_reachable(ip, timeout=1.0)


def ping_sweep(network: ipaddress.IPv4Network, workers: int = 128) -> set[str]:
    """ICMP echo to every host in the subnet; returns the IPs that replied."""
    hosts = [str(h) for h in network.hosts()]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        alive = ex.map(_ping_once, hosts)
    return {ip for ip, ok in zip(hosts, alive) if ok}


def discover(network: ipaddress.IPv4Network, iface: str, own_ip: str | None, own_mac: str | None) -> dict[str, str]:
    """Run the best available sweep and return ip -> mac for every live device."""
    found: dict[str, str] = {}
    arp_ok = False
    if netinfo.is_root():
        try:
            found.update(arp_sweep(network, iface))
            arp_ok = True
        except Exception as e:  # noqa: BLE001
            log.warning("ARP sweep failed (%s); falling back to ping sweep", e)
    if not arp_ok:
        alive = ping_sweep(network)
        table = plat.arp_table()
        for ip in alive:
            mac = normalise_mac(table.get(ip))
            if mac:  # skip hosts whose ARP entry is missing or incomplete
                found[ip] = mac
    # same format whichever sweep ran: lowercase, no placeholders
    found = {ip: m for ip, mac in found.items() if (m := normalise_mac(mac))}
    own = normalise_mac(own_mac)
    if own_ip and own:
        found[own_ip] = own
    return found


def resolve_hostnames(ips: list[str]) -> dict[str, str | None]:
    """Look up hostnames for many IPs in parallel (reverse DNS, then mDNS, then NetBIOS)."""
    with ThreadPoolExecutor(max_workers=32) as ex:
        return dict(zip(ips, ex.map(netinfo.hostname_for, ips)))
