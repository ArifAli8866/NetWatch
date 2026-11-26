"""A realistic simulated LAN for demos and development without a lab network.

It produces the same payloads as the real agent: devices, up/down status,
latency, open ports, bandwidth, protocol counts and - every few minutes - an
attack scenario (port scan, ARP spoofing, SYN/ICMP flood, rogue DHCP).
"""

from __future__ import annotations

import math
import random
import time
from dataclasses import dataclass, field

from . import netinfo

SUBNET = "192.168.10.0/24"
GATEWAY = "192.168.10.1"
AGENT_IP = "192.168.10.20"


def _prefix_for(vendor_hint: str) -> str:
    """Find a real OUI prefix for a vendor in nmap's database (so vendor lookups match)."""
    hint = vendor_hint.lower()
    db = netinfo._oui_db()  # noqa: SLF001
    for match in (lambda v: v.lower().startswith(hint), lambda v: hint in v.lower()):
        for prefix, vendor in db.items():
            if match(vendor):
                return ":".join(prefix[i : i + 2] for i in (0, 2, 4)).lower()
    return "02:00:00"


def _mac(prefix: str, rnd: random.Random) -> str:
    return prefix + ":" + ":".join(f"{rnd.randrange(256):02x}" for _ in range(3))


@dataclass
class SimDevice:
    ip: str
    mac: str
    hostname: str | None
    base_rtt: float
    jitter: float
    weight: float  # share of traffic
    ports: list[tuple[int, str]]
    flappy: float = 0.0  # probability of toggling state per sweep
    up: bool = True
    gateway: bool = False
    vendor: str | None = None
    extra: dict = field(default_factory=dict)


class SimulatedLAN:
    def __init__(self, seed: int = 7):
        rnd = random.Random(seed)
        self.rnd = random.Random()
        D = SimDevice
        spec = [
            ("192.168.10.1", "TP-Link", "router.lan", 1.2, 0.3, 0.0, [(53, "domain"), (80, "http"), (443, "https")], 0, True),
            (AGENT_IP, "Intel Corporate", "netwatch-agent", 0.05, 0.01, 0.4, [(22, "ssh")], 0, False),
            ("192.168.10.21", "Dell", "lab-pc-01", 2.0, 0.6, 1.6, [(135, "msrpc"), (139, "netbios-ssn"), (445, "microsoft-ds"), (3389, "ms-wbt-server")], 0, False),
            ("192.168.10.22", "Apple", "farhans-macbook", 4.5, 2.5, 2.4, [(5000, "upnp"), (7000, "afs3-fileserver")], 0.03, False),
            ("192.168.10.23", None, None, 18.0, 12.0, 1.8, [], 0.08, False),
            ("192.168.10.24", None, None, 24.0, 15.0, 1.2, [], 0.1, False),
            ("192.168.10.30", "Hewlett Packard", "hp-laserjet", 3.0, 1.0, 0.1, [(23, "telnet"), (80, "http"), (443, "https"), (631, "ipp"), (9100, "jetdirect")], 0, False),
            ("192.168.10.31", "Raspberry Pi", "pi-monitor", 1.8, 0.5, 0.3, [(22, "ssh"), (80, "http"), (1883, "mqtt")], 0, False),
            ("192.168.10.32", "Samsung", "living-room-tv", 6.0, 3.0, 3.5, [(8001, "vcom-tunnel"), (8080, "http-proxy"), (9197, "unknown")], 0.04, False),
            ("192.168.10.33", "Hangzhou Hikvision", "cam-entrance", 2.5, 0.8, 0.9, [(23, "telnet"), (80, "http"), (554, "rtsp"), (8000, "http-alt")], 0, False),
            ("192.168.10.40", "Synology", "nas", 0.9, 0.2, 1.4, [(80, "http"), (139, "netbios-ssn"), (443, "https"), (445, "microsoft-ds"), (5000, "upnp"), (5001, "commplex-link")], 0, False),
            ("192.168.10.41", "ASUSTek", "dev-desktop", 1.1, 0.3, 1.0, [(22, "ssh"), (3306, "mysql")], 0.02, False),
            ("192.168.10.42", "Xiaomi", None, 20.0, 10.0, 0.7, [], 0.12, False),
            ("192.168.10.50", "Espressif", "smart-plug", 9.0, 6.0, 0.02, [(80, "http")], 0.15, False),
        ]
        self.devices: list[SimDevice] = []
        for ip, vendor, host, rtt, jit, w, ports, flap, gw in spec:
            prefix = _prefix_for(vendor) if vendor else "da:a1:19"  # locally administered = randomised
            if not vendor:
                prefix = f"{rnd.choice(['da', 'aa', 'ee', '7a'])}:{rnd.randrange(256):02x}:{rnd.randrange(256):02x}"
            d = D(ip, _mac(prefix, rnd), host, rtt, jit, w, ports, flappy=flap, gateway=gw)
            d.vendor = netinfo.vendor_for(d.mac)
            self.devices.append(d)
        self.gateway = self.devices[0]
        self.attackers: dict[str, SimDevice] = {}
        self.blocked: set[str] = set()
        self.arp_protected = False
        self.next_attack = time.time() + 45
        self.active_attack: dict | None = None
        self.burst = 0.0

    # ------------------------------------------------------------------ traffic model
    def _daily(self, ts: float) -> float:
        """0..1 daytime curve peaking in the evening (local time)."""
        lt = time.localtime(ts)
        h = lt.tm_hour + lt.tm_min / 60
        return 0.25 + 0.75 * max(0.0, math.sin((h - 7) / 16 * math.pi)) if 7 <= h <= 23 else 0.12

    def bandwidth(self, ts: float, interval: float) -> tuple[dict, list[dict], dict]:
        r = self.rnd
        if r.random() < 0.04:
            self.burst = r.uniform(30, 90)  # a big download
        self.burst *= 0.8
        down_mbps = max(0.2, 22 * self._daily(ts) * r.uniform(0.7, 1.3) + self.burst)
        up_mbps = max(0.05, down_mbps * r.uniform(0.08, 0.22))
        if self.active_attack and self.active_attack["type"] in ("syn_flood", "icmp_flood"):
            down_mbps += 25
        bytes_in = down_mbps * 1e6 / 8 * interval
        bytes_out = up_mbps * 1e6 / 8 * interval
        live = [d for d in self.devices if d.up and not d.gateway]
        total_w = sum(d.weight * r.uniform(0.4, 1.6) for d in live) or 1
        devs = []
        for d in live:
            share = d.weight * r.uniform(0.4, 1.6) / total_w
            devs.append({"ip": d.ip, "bytes_in": int(bytes_in * share), "bytes_out": int(bytes_out * share)})
        pkts = (bytes_in + bytes_out) / 900
        proto = {
            "tcp": int(pkts * 0.38),
            "http": int(pkts * 0.41),
            "udp": int(pkts * 0.12),
            "dns": int(pkts * 0.03) + r.randrange(20, 60),
            "icmp": r.randrange(5, 40),
            "arp": r.randrange(10, 50),
            "other": int(pkts * 0.01),
        }
        if self.active_attack:
            t = self.active_attack["type"]
            if t == "syn_flood":
                proto["tcp"] += int(400 * interval)
            elif t == "icmp_flood":
                proto["icmp"] += int(250 * interval)
            elif t == "port_scan":
                proto["tcp"] += int(60 * interval)
            elif t == "arp_spoof":
                proto["arp"] += int(10 * interval)
        iface = {"name": "eth0", "bytes_in": int(bytes_in), "bytes_out": int(bytes_out), "interval_s": interval}
        return iface, devs, proto

    # ------------------------------------------------------------------ devices / latency
    def sweep(self, change: bool = True) -> list[dict]:
        out = []
        for d in self.devices:
            if change and d.flappy and self.rnd.random() < d.flappy:
                d.up = not d.up
            if d.up:
                out.append({"ip": d.ip, "mac": d.mac, "vendor": d.vendor, "hostname": d.hostname, "up": True, "is_gateway": d.gateway})
        for a in self.attackers.values():
            if a.up:
                out.append({"ip": a.ip, "mac": a.mac, "vendor": a.vendor, "hostname": None, "up": True})
        return out

    def _ping(self, base: float, jitter: float, loss_p: float = 0.0) -> dict:
        r = self.rnd
        rtts = [max(0.03, r.gauss(base, jitter)) for _ in range(5)]
        lost = sum(r.random() < loss_p for _ in range(5))
        rtts = rtts[: 5 - lost] or []
        if not rtts:
            return {"rtt_min": None, "rtt_avg": None, "rtt_max": None, "jitter": None, "loss": 100.0}
        jit = sum(abs(a - b) for a, b in zip(rtts[1:], rtts[:-1])) / max(1, len(rtts) - 1)
        return {
            "rtt_min": round(min(rtts), 2),
            "rtt_avg": round(sum(rtts) / len(rtts), 2),
            "rtt_max": round(max(rtts), 2),
            "jitter": round(jit, 2),
            "loss": round(100 * lost / 5, 1),
        }

    def latency(self, ts: float, devices: bool = True) -> list[dict]:
        busy = self._daily(ts)
        flood = self.active_attack and self.active_attack["type"] in ("syn_flood", "icmp_flood")
        out = [
            {"target": "gateway", "ip": GATEWAY, **self._ping(1.2 + (6 if flood else 0), 0.4 + busy * 0.6, 0.002)},
            {"target": "internet", "ip": "1.1.1.1", **self._ping(28 + busy * 18 + (60 if flood else 0), 3 + busy * 6, 0.01 + (0.15 if flood else 0))},
        ]
        if devices:
            for d in self.devices:
                if d.up and not d.gateway:
                    out.append({"target": d.ip, "ip": d.ip, **self._ping(d.base_rtt, d.jitter, 0.01 if d.base_rtt > 10 else 0)})
        return out

    def ports(self) -> list[dict]:
        return [
            {"ip": d.ip, "ports": [{"port": p, "protocol": "tcp", "service": s, "state": "open"} for p, s in d.ports]}
            for d in self.devices
        ]

    def ports_for(self, ip: str) -> list[dict] | None:
        for d in self.devices:
            if d.ip == ip:
                return [{"port": p, "protocol": "tcp", "service": s, "state": "open"} for p, s in d.ports]
        if ip in self.attackers:
            return [{"port": 22, "protocol": "tcp", "service": "ssh", "state": "open"}, {"port": 8080, "protocol": "tcp", "service": "http-proxy", "state": "open"}]
        return None

    # ------------------------------------------------------------------ attacks
    def _attacker(self) -> SimDevice | None:
        for ip in ("192.168.10.66", "192.168.10.77", "192.168.10.99", "192.168.10.123"):
            if ip not in self.blocked:
                if ip not in self.attackers:
                    mac = _mac(_prefix_for("Realtek"), self.rnd)
                    a = SimDevice(ip, mac, None, 3.0, 1.0, 0.5, [])
                    a.vendor = netinfo.vendor_for(mac)
                    self.attackers[ip] = a
                self.attackers[ip].up = True
                return self.attackers[ip]
        return None

    def attacks(self, now: float) -> list[dict]:
        alerts: list[dict] = []
        if self.active_attack and now > self.active_attack["until"]:
            self.active_attack = None
            for a in self.attackers.values():  # the attacker leaves the network
                a.up = False
        if now < self.next_attack or self.active_attack:
            return alerts
        self.next_attack = now + self.rnd.uniform(150, 360)
        kind = self.rnd.choice(["port_scan", "arp_spoof", "syn_flood", "icmp_flood", "port_scan", "rogue_dhcp"])
        a = self._attacker()
        if a is None and kind != "rogue_dhcp":
            return alerts
        victim = self.rnd.choice([d for d in self.devices if d.up and not d.gateway and d.ip != AGENT_IP] or self.devices)
        self.active_attack = {"type": kind, "until": now + self.rnd.uniform(20, 60)}
        if kind == "port_scan":
            n = self.rnd.randint(80, 1000)
            alerts.append({"type": "port_scan", "severity": "high", "src_ip": a.ip, "src_mac": a.mac, "target": victim.ip,
                           "message": f"{a.ip} probed {n} different ports on {victim.ip} within 10s (e.g. 21, 22, 23, 25, 53, 80, 110, 139…)."})
        elif kind == "arp_spoof":
            note = " Gateway entry is pinned, so the spoofed reply was ignored." if self.arp_protected else ""
            alerts.append({"type": "arp_spoof", "severity": "critical", "src_ip": a.ip, "src_mac": a.mac, "target": GATEWAY,
                           "message": f"ARP reply says {GATEWAY} (gateway) is at {a.mac}, but it is known to be at {self.gateway.mac}. Possible man-in-the-middle.{note}"})
        elif kind == "syn_flood":
            n = self.rnd.randint(400, 3000)
            alerts.append({"type": "syn_flood", "severity": "critical", "src_ip": a.ip, "src_mac": a.mac, "target": victim.ip,
                           "message": f"{n} TCP SYN packets/s to {victim.ip} with only {self.rnd.randint(0, 9)} completed handshakes (top source {a.ip})."})
        elif kind == "icmp_flood":
            n = self.rnd.randint(120, 900)
            alerts.append({"type": "icmp_flood", "severity": "high", "src_ip": a.ip, "src_mac": a.mac, "target": victim.ip,
                           "message": f"{n} ICMP echo requests/s to {victim.ip} (top source {a.ip})."})
        else:
            rogue = "192.168.10.250"
            alerts.append({"type": "rogue_dhcp", "severity": "critical", "src_ip": rogue, "src_mac": _mac(_prefix_for("Netgear"), self.rnd), "target": "LAN",
                           "message": f"DHCP offer from {rogue}, which is not the gateway ({GATEWAY})."})
        return alerts

    # ------------------------------------------------------------------ commands
    def handle(self, cmd: dict) -> tuple[bool, object]:
        t, target = cmd["type"], cmd.get("target")
        if t == "block":
            self.blocked.add(target)
            if target in self.attackers:
                self.attackers[target].up = False
            return True, {"message": f"[simulated] iptables -A NETWATCH -s {target} -j DROP"}
        if t == "unblock":
            self.blocked.discard(target)
            return True, {"message": f"[simulated] iptables -D NETWATCH -s {target} -j DROP"}
        if t == "arp_protect":
            self.arp_protected = True
            return True, {"message": f"[simulated] ip neigh replace {target} lladdr {self.gateway.mac} nud permanent", "mac": self.gateway.mac}
        if t == "arp_unprotect":
            self.arp_protected = False
            return True, {"message": f"[simulated] ip neigh del {target}"}
        if t == "scan":
            ports = self.ports_for(target)
            if ports is None:
                return False, {"error": f"{target} did not respond"}
            return True, {"ports": ports, "ip": target}
        if t == "speedtest":
            dl = round(self.rnd.uniform(35, 95), 1)
            return True, {"download_mbps": dl, "upload_mbps": round(dl * self.rnd.uniform(0.2, 0.45), 1), "ping_ms": round(self.rnd.uniform(18, 40), 1), "server": "simulated"}
        if t in ("ping", "traceroute") and target and target.startswith("192.168.10."):
            if t == "ping":
                return True, {"output": "\n".join(f"64 bytes from {target}: icmp_seq={i} ttl=64 time={self.rnd.uniform(0.8, 4):.2f} ms" for i in range(1, 5))}
            return True, {"output": f"traceroute to {target}, 20 hops max\n 1  {target}  {self.rnd.uniform(0.8, 3):.3f} ms"}
        return False, {"error": "not simulated"}  # caller falls back to the real tool
