"""Packet capture: per-device traffic, protocol mix and attack detection rules.

Rules (proposal section 4.2):
  * ARP spoofing   - the MAC of a known IP (especially the gateway) changes,
                     or one MAC claims several IPs
  * Port scan      - one source contacts many different ports on a host in a short time
  * SYN flood      - SYN rate to one host crosses a threshold without completed handshakes
  * ICMP flood     - echo-request rate to one host crosses a threshold
  * Rogue DHCP     - DHCP offers/acks from a server other than the real gateway
  (Unknown devices are detected by the server when a new MAC appears.)
"""

from __future__ import annotations

import ipaddress
import logging
import threading
import time
from collections import Counter, defaultdict

_BAD_MACS = {"00:00:00:00:00:00", "ff:ff:ff:ff:ff:ff"}


def _valid_mac(mac: str) -> bool:
    return len(mac) == 17 and mac not in _BAD_MACS


log = logging.getLogger("netwatch.detector")


class Detector:
    def __init__(self, cfg, network: ipaddress.IPv4Network, gateway_ip: str | None, own_ip: str | None):
        self.cfg = cfg
        self.network = network
        self.gateway_ip = gateway_ip
        self.own_ip = own_ip
        self.own_mac: str | None = None
        self.lock = threading.Lock()
        self.sniffer = None

        # traffic accounting (reset on every collect)
        self.dev_bytes: dict[str, list[int]] = defaultdict(lambda: [0, 0])  # ip -> [in, out]
        self.protocols: Counter = Counter()

        # detection state
        self.ip_mac: dict[str, str] = {}  # trusted view of ip -> mac
        self.mac_ips: dict[str, dict[str, float]] = defaultdict(dict)  # mac -> {ip: last_seen}
        self.trusted_macs: set[str] = set()
        self.scan_ports: dict[tuple[str, str], dict[int, float]] = defaultdict(dict)  # (src,dst) -> {port: ts}
        self.syn: Counter = Counter()  # dst -> SYNs in the current second
        self.syn_src: dict[str, Counter] = defaultdict(Counter)
        self.ack: Counter = Counter()  # dst -> bare ACKs (handshake completions)
        self.icmp: Counter = Counter()
        self.icmp_src: dict[str, Counter] = defaultdict(Counter)
        self.alerts: list[dict] = []
        self.cooldown: dict[tuple, float] = {}
        self._stop = threading.Event()

    # ------------------------------------------------------------------ lifecycle
    def start(self, iface: str):
        from scapy.all import AsyncSniffer

        self.sniffer = AsyncSniffer(iface=iface, prn=self._on_packet, store=False)
        self.sniffer.start()
        threading.Thread(target=self._evaluate_loop, daemon=True, name="detector").start()
        log.info("packet capture started on %s", iface)

    def stop(self):
        self._stop.set()
        if self.sniffer:
            try:
                self.sniffer.stop()
            except Exception:  # noqa: BLE001
                pass

    def learn(self, ip_mac: dict[str, str]):
        """Seed the IP->MAC table from a discovery sweep (first value wins)."""
        with self.lock:
            for ip, mac in ip_mac.items():
                mac = (mac or "").lower()
                if not _valid_mac(mac):
                    continue
                if not _valid_mac(self.ip_mac.get(ip, "")):
                    self.ip_mac[ip] = mac

    def set_trusted(self, macs: list[str]):
        with self.lock:
            self.trusted_macs = {m.lower() for m in macs}

    # ------------------------------------------------------------------ collection
    def collect(self) -> tuple[list[dict], dict, list[dict]]:
        with self.lock:
            devs = [{"ip": ip, "bytes_in": v[0], "bytes_out": v[1]} for ip, v in self.dev_bytes.items() if v[0] or v[1]]
            proto = {k: self.protocols.get(k, 0) for k in ("tcp", "udp", "icmp", "dns", "http", "arp", "other")}
            alerts = self.alerts
            self.dev_bytes = defaultdict(lambda: [0, 0])
            self.protocols = Counter()
            self.alerts = []
        return devs, proto, alerts

    # ------------------------------------------------------------------ helpers
    def _in_lan(self, ip: str) -> bool:
        try:
            return ipaddress.ip_address(ip) in self.network
        except ValueError:
            return False

    def _alert(self, key: tuple, cooldown: float, **a):
        now = time.time()
        if self.cooldown.get(key, 0) > now:
            return
        self.cooldown[key] = now + cooldown
        self.alerts.append(a)
        log.warning("ALERT %s: %s", a["type"], a["message"])

    # ------------------------------------------------------------------ per packet
    def _on_packet(self, pkt):
        from scapy.layers.inet import ICMP, IP, TCP, UDP
        from scapy.layers.l2 import ARP, Ether

        try:
            with self.lock:
                if ARP in pkt:
                    self.protocols["arp"] += 1
                    self._arp(pkt[ARP])
                    return
                if IP not in pkt:
                    self.protocols["other"] += 1
                    return
                ip = pkt[IP]
                size = len(pkt)
                if self._in_lan(ip.src):
                    self.dev_bytes[ip.src][1] += size
                if self._in_lan(ip.dst):
                    self.dev_bytes[ip.dst][0] += size

                if TCP in pkt:
                    t = pkt[TCP]
                    self.protocols["http" if 80 in (t.sport, t.dport) or 443 in (t.sport, t.dport) or 8080 in (t.sport, t.dport) else "tcp"] += 1
                    flags = int(t.flags)
                    syn, ack = bool(flags & 0x02), bool(flags & 0x10)
                    if syn and not ack:
                        self.syn[ip.dst] += 1
                        self.syn_src[ip.dst][ip.src] += 1
                        self.scan_ports[(ip.src, ip.dst)][t.dport] = time.time()
                    elif ack and not syn and not (flags & 0x01) and not (flags & 0x04):
                        self.ack[ip.dst] += 1
                elif UDP in pkt:
                    u = pkt[UDP]
                    if 53 in (u.sport, u.dport):
                        self.protocols["dns"] += 1
                    else:
                        self.protocols["udp"] += 1
                    if u.sport == 67 and u.dport == 68:
                        self._dhcp(pkt, ip)
                elif ICMP in pkt:
                    self.protocols["icmp"] += 1
                    if pkt[ICMP].type == 8:
                        self.icmp[ip.dst] += 1
                        self.icmp_src[ip.dst][ip.src] += 1
                else:
                    self.protocols["other"] += 1
                _ = Ether  # keep import for scapy layer binding
        except Exception as e:  # noqa: BLE001 - never let one bad packet kill the sniffer
            log.debug("packet error: %s", e)

    def _arp(self, arp):
        if arp.op != 2 and not (arp.op == 1 and arp.psrc == arp.pdst):  # replies and gratuitous ARP
            return
        ip, mac = arp.psrc, arp.hwsrc.lower()
        if ip in ("0.0.0.0",) or not self._in_lan(ip):
            return
        now = time.time()
        if not _valid_mac(mac):
            return
        known = self.ip_mac.get(ip)
        if known and not _valid_mac(known):
            known = None  # placeholder learned from an incomplete ARP entry
        if ip == self.own_ip and self.own_mac and mac == self.own_mac:
            known = known or mac  # our own announcements are never spoofing
        if known and known != mac:
            is_gw = ip == self.gateway_ip
            attacker_ip = next((i for i, m in self.ip_mac.items() if m == mac and i != ip), None)
            self._alert(
                ("arp_spoof", ip, mac),
                60,
                type="arp_spoof",
                severity="critical" if is_gw else "high",
                src_ip=attacker_ip,
                src_mac=mac,
                target=ip,
                message=(
                    f"ARP reply says {ip}{' (gateway)' if is_gw else ''} is at {mac}, "
                    f"but it is known to be at {known}. Possible man-in-the-middle."
                ),
            )
        elif not known:
            self.ip_mac[ip] = mac
        self.mac_ips[mac][ip] = now
        recent = [i for i, ts in self.mac_ips[mac].items() if now - ts < 60]
        if len(recent) >= 3 and mac not in self.trusted_macs:
            self._alert(
                ("arp_multi", mac),
                120,
                type="arp_spoof",
                severity="high",
                src_ip=None,
                src_mac=mac,
                target=", ".join(sorted(recent)[:5]),
                message=f"One MAC address ({mac}) is claiming {len(recent)} different IP addresses.",
            )

    def _dhcp(self, pkt, ip):
        from scapy.layers.dhcp import DHCP

        if DHCP not in pkt:
            return
        opts = {o[0]: o[1] for o in pkt[DHCP].options if isinstance(o, tuple) and len(o) >= 2}
        msg = {"offer": 2, "ack": 5}.get(opts.get("message-type"), opts.get("message-type"))
        if msg not in (2, 5):  # offer, ack
            return
        server = opts.get("server_id", ip.src)
        allowed = {self.gateway_ip, *self.cfg.dhcp_servers}
        if server not in allowed:
            self._alert(
                ("rogue_dhcp", server),
                300,
                type="rogue_dhcp",
                severity="critical",
                src_ip=str(server),
                src_mac=pkt.src.lower() if hasattr(pkt, "src") else None,
                target="LAN",
                message=f"DHCP {'offer' if msg == 2 else 'ack'} from {server}, which is not the gateway ({self.gateway_ip}).",
            )

    # ------------------------------------------------------------------ rate rules (every second)
    def _evaluate_loop(self):
        while not self._stop.wait(1.0):
            with self.lock:
                self._evaluate()

    def _evaluate(self):
        now = time.time()
        cfg = self.cfg
        # SYN flood: many SYNs, few completed handshakes
        for dst, n in self.syn.items():
            # ignore SYNs sent by the agent itself (its own port scans)
            if self.own_ip:
                n -= self.syn_src[dst].pop(self.own_ip, 0)
            for src in [s for s in self.syn_src[dst] if self.ip_mac.get(s) in self.trusted_macs]:
                n -= self.syn_src[dst].pop(src, 0)
            if n >= cfg.syn_rate and self.syn_src[dst] and self.ack.get(dst, 0) < n * 0.2:
                src, src_n = self.syn_src[dst].most_common(1)[0]
                distinct = len(self.syn_src[dst])
                self._alert(
                    ("syn_flood", dst),
                    60,
                    type="syn_flood",
                    severity="critical",
                    src_ip=src if distinct <= 3 else None,
                    src_mac=None,
                    target=dst,
                    message=f"{n} TCP SYN packets/s to {dst} with only {self.ack.get(dst, 0)} completed handshakes"
                    + (f" (top source {src}: {src_n})." if distinct <= 3 else f" from {distinct} sources (likely spoofed)."),
                )
        # ICMP flood
        for dst, n in self.icmp.items():
            if self.own_ip:
                n -= self.icmp_src[dst].pop(self.own_ip, 0)
            for src in [s for s in self.icmp_src[dst] if self.ip_mac.get(s) in self.trusted_macs]:
                n -= self.icmp_src[dst].pop(src, 0)
            if n >= cfg.icmp_rate and self.icmp_src[dst]:
                src, src_n = self.icmp_src[dst].most_common(1)[0]
                self._alert(
                    ("icmp_flood", dst),
                    60,
                    type="icmp_flood",
                    severity="high",
                    src_ip=src,
                    src_mac=None,
                    target=dst,
                    message=f"{n} ICMP echo requests/s to {dst} (top source {src}: {src_n}/s).",
                )
        self.syn.clear()
        self.ack.clear()
        self.icmp.clear()
        self.syn_src.clear()
        self.icmp_src.clear()

        # Prune expired cooldowns and stale mac->ip observations
        self.cooldown = {k: exp for k, exp in self.cooldown.items() if exp > now}
        for mac in list(self.mac_ips):
            fresh = {ip: ts for ip, ts in self.mac_ips[mac].items() if now - ts < 120}
            if fresh:
                self.mac_ips[mac] = fresh
            else:
                del self.mac_ips[mac]

        # Port scan: distinct destination ports in the sliding window
        window = cfg.portscan_window
        for key in list(self.scan_ports):
            ports = {p: ts for p, ts in self.scan_ports[key].items() if now - ts <= window}
            if not ports:
                del self.scan_ports[key]
                continue
            self.scan_ports[key] = ports
            src, dst = key
            if src == self.own_ip:  # our own scheduled Nmap scans
                continue
            src_mac = self.ip_mac.get(src)
            if src_mac and src_mac in self.trusted_macs:
                continue
            if len(ports) >= cfg.portscan_ports:
                sample = ", ".join(str(p) for p in sorted(ports)[:8])
                self._alert(
                    ("port_scan", src, dst),
                    120,
                    type="port_scan",
                    severity="high",
                    src_ip=src,
                    src_mac=src_mac,
                    target=dst,
                    message=f"{src} probed {len(ports)} different ports on {dst} within {int(window)}s (e.g. {sample}…).",
                )
