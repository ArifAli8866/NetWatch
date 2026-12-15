"""Device discovery: ARP sweep (layer 2) plus ICMP ping sweep (layer 3)."""

from __future__ import annotations

import errno
import ipaddress
import logging
import re
import select
import socket
import time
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


NUDGE_PORT = 33434  # traceroute's first port: normally closed, so nothing is triggered on the device
ARP_SETTLE = 0.2  # seconds to let late ARP replies land in the OS table


def _usable_hosts(network: ipaddress.IPv4Network) -> int:
    """Number of addresses a device can have (network and broadcast excluded; /31 and /32 have none to drop)."""
    return network.num_addresses - 2 if network.prefixlen < 31 else network.num_addresses


def scan_network(network: ipaddress.IPv4Network, own_ip: str | None, max_hosts: int = 1024) -> ipaddress.IPv4Network:
    """The part of ``network`` to sweep, so a huge subnet does not stall every sweep.

    Networks with at most ``max_hosts`` usable hosts are swept whole. Bigger ones (/16, /20 …)
    are narrowed to the /22 (1022 hosts) that contains this computer, or the first /22 if
    ``own_ip`` is missing or not inside ``network``.
    """
    if _usable_hosts(network) <= max_hosts or network.prefixlen >= 22:
        return network
    if own_ip:
        try:
            own = ipaddress.IPv4Address(own_ip)
        except ValueError:
            own = None
        if own is not None and own in network:
            return ipaddress.ip_network(f"{own}/22", strict=False)
    return next(network.subnets(new_prefix=22))


def _udp_nudge(ips: list[str], port: int = NUDGE_PORT) -> None:
    """Send one empty UDP packet to each IP, without waiting for any answer. No root needed.

    To send *any* IP packet on the LAN, the OS must first learn the target's MAC, so it
    broadcasts an ARP request. Devices answer ARP even when their firewall drops ping (ARP
    is below IP, so IP firewalls never see it), and the answer lands in the OS ARP table.
    One non-blocking socket sends to all IPs in a few milliseconds, so they go out together.
    """
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setblocking(False)
        for ip in ips:
            try:
                s.sendto(b"", (ip, port))
            except OSError:  # no route, send buffer full, host unreachable: just skip it
                continue


# Ports that most devices either answer or actively refuse: web, SSH, SMB/RPC (Windows),
# RDP, mDNS (Apple/Linux) and 62078 (iPhone/iPad lockdown service).
LIVENESS_PORTS = (80, 443, 22, 445, 135, 3389, 5353, 62078)
# "Connection refused" (the device sent a TCP RST). 10061 is Windows' WSAECONNREFUSED.
_REFUSED = {errno.ECONNREFUSED, 10061}
# Linux states that prove the device answered very recently. DELAY and PROBE are *not* here:
# sending anything to a STALE entry (our UDP nudge does) moves it to DELAY, then PROBE,
# so ghosts are in those states too until the kernel gives up.
FRESH_STATES = {"REACHABLE", "PERMANENT"}


def _tcp_alive(ip: str, ports: tuple[int, ...], timeout: float) -> bool:
    """True if ``ip`` accepts or refuses a TCP connection on any of ``ports`` within ``timeout``.

    Both answers prove the device is on the wire right now: an open port completes the
    handshake (SYN -> SYN/ACK), a closed one sends RST, which shows up as ECONNREFUSED.
    A device that left sends nothing, so every attempt just times out.
    All ports are tried at the same time with non-blocking sockets, so one IP costs at most
    ``timeout`` seconds. Ordinary connect() calls: no root and no raw sockets needed.
    """
    socks: list[socket.socket] = []
    try:
        for port in ports:
            s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            s.setblocking(False)
            socks.append(s)
            rc = s.connect_ex((ip, port))
            if rc == 0 or rc in _REFUSED:  # answered immediately (common on loopback)
                return True
        deadline = time.monotonic() + timeout
        pending = list(socks)
        while pending:
            left = deadline - time.monotonic()
            if left <= 0:
                return False
            # Windows reports a failed connect in the "exceptional" list, POSIX in "writable"
            _, writable, failed = select.select([], pending, pending, left)
            for s in set(writable) | set(failed):
                err = s.getsockopt(socket.SOL_SOCKET, socket.SO_ERROR)
                if err == 0 or err in _REFUSED:
                    return True
                pending.remove(s)  # unreachable / other error on this port: try the rest
        return False
    except OSError:
        return False
    finally:
        for s in socks:
            s.close()


def tcp_liveness_probe(
    ips: list[str],
    ports: tuple[int, ...] = LIVENESS_PORTS,
    timeout: float = 0.35,
) -> set[str]:
    """Return the IPs that prove they are live by completing or refusing a TCP connection.

    Used to check ARP-table entries that may be left over from devices that already left.
    IPs are checked in parallel (up to 32 at a time).
    """
    if not ips:
        return set()
    with ThreadPoolExecutor(max_workers=min(32, len(ips))) as ex:
        results = ex.map(lambda ip: _tcp_alive(ip, ports, timeout), ips)
    return {ip for ip, ok in zip(ips, results) if ok}


def _arp_candidates(wanted: set[str]) -> dict[str, tuple[str, str]]:
    """ARP entries inside the swept range with a valid MAC: ip -> (mac, state)."""
    out = {}
    for ip, (raw_mac, state) in plat.arp_states().items():
        mac = normalise_mac(raw_mac)
        if ip in wanted and mac:  # skip other subnets and missing/incomplete entries
            out[ip] = (mac, state)
    return out


def discover(
    network: ipaddress.IPv4Network,
    iface: str,
    own_ip: str | None,
    own_mac: str | None,
    max_hosts: int | None = 1024,
) -> dict[str, str]:
    """Run the best available sweep and return ip -> mac for every live device.

    ``max_hosts``: larger networks are narrowed with scan_network(); None sweeps everything
    (the agent's --allow-large option).
    """
    target = network if max_hosts is None else scan_network(network, own_ip, max_hosts)
    if target != network:
        log.info("network %s is large: sweeping only %s", network, target)
    found: dict[str, str] = {}
    arp_ok = False
    if netinfo.is_root():
        try:
            found.update(arp_sweep(target, iface))
            arp_ok = True
        except Exception as e:  # noqa: BLE001
            log.warning("ARP sweep failed (%s); falling back to ping sweep", e)
    if not arp_ok:
        hosts = [str(h) for h in target.hosts()]
        _udp_nudge(hosts)  # starts ARP for every host, also ICMP-silent ones
        alive = ping_sweep(target)  # pings also give the ARP replies time to arrive
        time.sleep(ARP_SETTLE)
        wanted = set(hosts)  # inside the swept range, network and broadcast excluded
        candidates = _arp_candidates(wanted)
        # The ARP table also remembers devices that left minutes ago ("ghosts"). Trust an
        # entry only if it answered ping or the kernel confirmed it recently; check the rest.
        suspects = []
        for ip, (mac, state) in candidates.items():
            if ip in alive or state in FRESH_STATES:
                found[ip] = mac
            else:  # STALE / DELAY / PROBE on Linux, DYNAMIC / STATIC on macOS and Windows
                suspects.append(ip)
        if suspects:
            confirmed = tcp_liveness_probe(suspects)
            # the probes are real traffic, so the kernel may have just confirmed some entries
            now_fresh = {ip for ip, (_m, st) in _arp_candidates(set(suspects)).items() if st in FRESH_STATES}
            for ip in suspects:
                if ip in confirmed or ip in now_fresh:
                    found[ip] = candidates[ip][0]
            ghosts = len(suspects) - len(confirmed | now_fresh)
            if ghosts:
                log.debug("ignored %d stale ARP entries that did not answer TCP", ghosts)
    # same format whichever sweep ran: lowercase, no placeholders
    found = {ip: m for ip, mac in found.items() if (m := normalise_mac(mac))}
    own = normalise_mac(own_mac)
    if own_ip and own:
        found[own_ip] = own
    return found


def resolve_hostnames(ips: list[str]) -> dict[str, str | None]:
    """Look up hostnames for many IPs in parallel (reverse DNS, then mDNS, then NetBIOS)."""
    if not ips:
        return {}
    with ThreadPoolExecutor(max_workers=32) as ex:
        return dict(zip(ips, ex.map(netinfo.hostname_for, ips)))


class HostnameRefresher:
    """Decides after each sweep which devices need a (new) hostname lookup.

    - a new IP is looked up once;
    - if an IP now belongs to a different MAC (DHCP gave it to another device), the old
      device's cached name is dropped and the IP is looked up again;
    - a device still without a name is retried every ``retry_after`` seconds, because it may
      have been asleep or not answering mDNS/NetBIOS the first time.
    """

    def __init__(self, retry_after: float = 300.0, clock=time.monotonic, resolve=None):
        self.retry_after = retry_after
        self.clock = clock
        self.resolve = resolve or resolve_hostnames
        self.last_mac: dict[str, str] = {}  # ip -> MAC it had at the last sweep
        self.last_try: dict[str, float] = {}  # ip -> when we last looked it up

    def due(self, found: dict[str, str]) -> list[str]:
        """IPs from this sweep (ip -> mac) that need a lookup now. Clears stale names."""
        now = self.clock()
        todo = []
        for ip, mac in found.items():
            prev_mac = self.last_mac.get(ip)
            if prev_mac is not None and prev_mac != mac:
                netinfo.invalidate_hostname(ip)  # the name belonged to the previous device
                todo.append(ip)
            elif ip not in self.last_try:
                todo.append(ip)
            elif netinfo.cached_hostname(ip) is None and now - self.last_try[ip] >= self.retry_after:
                todo.append(ip)
            self.last_mac[ip] = mac
        if len(self.last_mac) > 4096:  # keep memory bounded on very busy networks
            self.last_mac = {ip: found[ip] for ip in found}
            self.last_try = {ip: t for ip, t in self.last_try.items() if ip in found}
        return todo

    def refresh(self, found: dict[str, str]) -> dict[str, str | None]:
        """Look up the IPs that are due and return ip -> hostname (or None) for every found device."""
        todo = self.due(found)
        names = self.resolve(todo) if todo else {}
        now = self.clock()
        for ip in todo:
            self.last_try[ip] = now
        return {ip: names.get(ip) or netinfo.cached_hostname(ip) for ip in found}
