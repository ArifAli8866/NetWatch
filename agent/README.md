# NetWatch agent

The Python agent runs inside the LAN. It discovers and measures devices,
captures packets to detect attacks, uploads results to the dashboard over
HTTPS (HMAC-signed), and applies block / ARP-protection / tool commands.

## Install

```bash
pip install -r requirements.txt     # scapy, psutil
sudo apt install nmap               # for port scanning (optional but recommended)
```

## Run

```bash
# Real network (root needed for ARP sweep, packet capture, blocking):
sudo NETWATCH_SERVER=https://your-app.vercel.app NETWATCH_API_KEY=<key> \
     python3 netwatch_agent.py

# Demo without a lab network (virtual LAN + 24h of history):
NETWATCH_API_KEY=<key> python3 netwatch_agent.py --simulate --backfill 24

# Or use the launcher (reads agent/.env):
cp .env.example .env && ./run.sh
```

Key options (also settable as `NETWATCH_*` env vars):

| Flag | Meaning |
| --- | --- |
| `--server URL` | Dashboard URL |
| `--api-key KEY` | Shared key (matches `AGENT_API_KEY` on the server) |
| `--iface`, `--subnet`, `--gateway` | Override auto-detection |
| `--tick N` | Seconds between uploads (default 5) |
| `--simulate` / `--backfill H` | Simulated LAN / upload H hours of history first |
| `--no-sniff`, `--no-portscan` | Disable packet capture / port scans |
| `-v` | Verbose logging |

Run as a service with `netwatch.service` (systemd).

## Platforms

| OS | How to run | Features |
| --- | --- | --- |
| **Linux** | `curl -fsSL <server>/install.sh \| NETWATCH_API_KEY=<key> bash` | Everything (with `sudo`: attack detection + blocking) |
| **Windows** | PowerShell: `$env:NETWATCH_API_KEY="<key>"; irm <server>/install.ps1 \| iex` | Discovery, latency, port scans, bandwidth; firewall blocking when PowerShell is run as Administrator |
| **macOS** | same `curl \| bash` command as Linux | Discovery, latency, port scans, bandwidth |

Core monitoring works everywhere with no extra tools — the agent includes a
built-in port scanner, so Nmap is optional. Packet capture and attack detection
are Linux-only (they need raw sockets). Firewall blocking works on Linux
(iptables, with `sudo`) and Windows (Windows Defender Firewall rules named
`NetWatch block <ip>`, when the agent runs as Administrator).

## What needs root

| Feature | Root? | Fallback without root |
| --- | --- | --- |
| ARP sweep | yes | ICMP ping sweep + kernel ARP table |
| Packet capture / attack detection | yes | disabled |
| Firewall blocking (iptables / Windows Firewall) | root / Administrator | command fails with a clear message |
| Gateway ARP pinning | yes | command fails with a clear message |
| Latency, port scans, bandwidth, tools | no | — |

## Modules

| File | Responsibility |
| --- | --- |
| `netwatch_agent.py` | Main loop, command dispatch, simulated mode, back-fill |
| `netwatch/config.py` | CLI flags and environment variables |
| `netwatch/api.py` | Signed HTTPS client (HMAC-SHA256) |
| `netwatch/netinfo.py` | Interface/gateway detection, OUI vendor lookup, reverse DNS |
| `netwatch/discovery.py` | ARP + ICMP sweeps |
| `netwatch/latency.py` | RTT, jitter, packet loss |
| `netwatch/portscan.py` | Nmap TCP scan + XML parsing |
| `netwatch/detector.py` | Packet capture, per-device traffic, attack rules |
| `netwatch/defence.py` | iptables blocking, static ARP entries |
| `netwatch/tools.py` | ping, traceroute, DNS lookup, speed test |
| `netwatch/simulator.py` | Virtual LAN for demos |
| `tests/` | Detection-rule unit tests (no root/network needed) |

## Tests

```bash
python3 -m unittest discover -s tests -v
```
