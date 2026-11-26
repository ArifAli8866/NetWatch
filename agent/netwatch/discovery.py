"""Device discovery: ARP sweep (layer 2) plus ICMP ping sweep (layer 3)."""

from __future__ import annotations

import ipaddress
import logging
import socket
import subprocess
from concurrent.futures import ThreadPoolExecutor

from . import netinfo

log = logging.getLogger("netwatch.discovery")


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
    try:
        r = subprocess.run(["ping", "-c", "1", "-W", "1", "-n", "-q", ip], capture_output=True, timeout=3)
        return r.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False


def ping_sweep(network: ipaddress.IPv4Network, workers: int = 128) -> set[str]:
    """ICMP echo to every host in the subnet; returns the IPs that replied."""
    hosts = [str(h) for h in network.hosts()]
    with ThreadPoolExecutor(max_workers=workers) as ex:
        alive = ex.map(_ping_once, hosts)
    return {ip for ip, ok in zip(hosts, alive) if ok}


def discover(network: ipaddress.IPv4Network, iface: str, own_ip: str | None, own_mac: str | None) -> dict[str, str]:
    """Run the best available sweep and return ip -> mac for every live device."""
    found: dict[str, str] = {}
    if netinfo.is_root():
        try:
            found.update(arp_sweep(network, iface))
        except Exception as e:  # noqa: BLE001
            log.warning("ARP sweep failed (%s); falling back to ping sweep", e)
    if not found:
        alive = ping_sweep(network)
        table = netinfo.neighbours(iface)
        found.update({ip: table[ip] for ip in alive if ip in table})
    if own_ip and own_mac:
        found[own_ip] = own_mac
    return found


def resolve_hostnames(ips: list[str]) -> dict[str, str | None]:
    socket.setdefaulttimeout(1.5)
    with ThreadPoolExecutor(max_workers=32) as ex:
        return dict(zip(ips, ex.map(netinfo.hostname_for, ips)))
