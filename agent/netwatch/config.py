"""Agent configuration from environment variables and command-line flags."""

from __future__ import annotations

import argparse
import os
from dataclasses import dataclass


@dataclass
class Config:
    server: str
    api_key: str
    iface: str | None = None
    subnet: str | None = None
    gateway: str | None = None
    internet_target: str = "1.1.1.1"
    tick: float = 5.0  # seconds between uploads (bandwidth sample period)
    latency_every: int = 2  # ticks between gateway/internet latency checks
    discovery_every: int = 6  # ticks between full ARP/ping sweeps
    portscan_interval: int = 1800  # seconds between port scans of the same device
    allow_large: bool = False
    no_sniff: bool = False
    no_portscan: bool = False
    simulate: bool = False
    backfill_hours: float = 0
    verbose: bool = False
    # detection thresholds
    portscan_ports: int = 20  # distinct ports from one source within the window
    portscan_window: float = 10.0
    syn_rate: int = 100  # SYN packets / second to one host
    icmp_rate: int = 50  # echo requests / second to one host
    dhcp_servers: tuple[str, ...] = ()  # allowed DHCP servers (gateway is always allowed)


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if not raw or not raw.strip():
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name)
    if not raw or not raw.strip():
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def load() -> Config:
    p = argparse.ArgumentParser(description="NetWatch LAN agent")
    p.add_argument("--server", default=os.getenv("NETWATCH_SERVER", "http://localhost:3000"), help="Dashboard URL")
    p.add_argument("--api-key", default=os.getenv("NETWATCH_API_KEY", ""), help="Agent API key (AGENT_API_KEY on the server)")
    p.add_argument("--iface", default=os.getenv("NETWATCH_IFACE"), help="Network interface (default: the one with the default route)")
    p.add_argument("--subnet", default=os.getenv("NETWATCH_SUBNET"), help="Subnet to sweep in CIDR form, e.g. 192.168.1.0/24")
    p.add_argument("--gateway", default=os.getenv("NETWATCH_GATEWAY"), help="Gateway IP (default: from the routing table)")
    p.add_argument("--internet-target", default=os.getenv("NETWATCH_INTERNET", "1.1.1.1"))
    p.add_argument("--tick", type=float, default=_env_float("NETWATCH_TICK", 5.0))
    p.add_argument("--portscan-interval", type=int, default=_env_int("NETWATCH_PORTSCAN_INTERVAL", 1800))
    p.add_argument("--allow-large", action="store_true", help="Allow sweeping subnets larger than /22")
    p.add_argument("--no-sniff", action="store_true", help="Disable packet capture (no attack detection)")
    p.add_argument("--no-portscan", action="store_true", help="Disable automatic port scans")
    p.add_argument("--simulate", action="store_true", help="Generate a realistic simulated LAN instead of scanning")
    p.add_argument("--backfill", type=float, default=0, metavar="HOURS", help="(simulate) upload this many hours of history first")
    p.add_argument("--syn-rate", type=int, default=_env_int("NETWATCH_SYN_RATE", 100))
    p.add_argument("--icmp-rate", type=int, default=_env_int("NETWATCH_ICMP_RATE", 50))
    p.add_argument("--portscan-ports", type=int, default=_env_int("NETWATCH_PORTSCAN_PORTS", 20))
    p.add_argument("--dhcp-server", action="append", default=[], help="Additional allowed DHCP server IP")
    p.add_argument("-v", "--verbose", action="store_true")
    a = p.parse_args()
    if not a.api_key:
        p.error("an API key is required: set NETWATCH_API_KEY or pass --api-key")
    if a.internet_target.startswith("-"):
        p.error("--internet-target cannot start with '-'")
    return Config(
        server=a.server.rstrip("/"),
        api_key=a.api_key,
        iface=a.iface,
        subnet=a.subnet,
        gateway=a.gateway,
        internet_target=a.internet_target,
        tick=max(1.0, a.tick),
        portscan_interval=a.portscan_interval,
        allow_large=a.allow_large,
        no_sniff=a.no_sniff,
        no_portscan=a.no_portscan,
        simulate=a.simulate,
        backfill_hours=a.backfill,
        verbose=a.verbose,
        syn_rate=a.syn_rate,
        icmp_rate=a.icmp_rate,
        portscan_ports=a.portscan_ports,
        dhcp_servers=tuple(a.dhcp_server),
    )
