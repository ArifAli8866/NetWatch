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

## Quick checks from the command line

Run a single check without starting the agent (from the `agent/` folder).
Every check has a timeout and retries, and reports DOWN only after all
attempts fail.

```bash
python -m netwatch ping 192.168.1.1
python -m netwatch port 192.168.1.10 22
python -m netwatch http https://example.com
python -m netwatch dns example.com            # IPs + resolution time
python -m netwatch ssl example.com            # days left, warns under 14
python -m netwatch ssl example.com --port 8443 --warn-days 30
```

| Option | Meaning |
| --- | --- |
| `--timeout S` | Seconds to wait per attempt (default 5) |
| `--retries N` | Extra attempts before reporting DOWN (default 2) |
| `--delay S` | Seconds between attempts (default 0.5) |
| `--json` | Print the result as JSON |
| `-v` | Log every failed attempt |

Example output:

```text
[UP] dns example.com: example.com resolves to 93.184.216.34 (12.4 ms, 1 attempt)
[DOWN] port 192.168.1.10:22: connection refused (no response, 3 attempts)
```

Every check returns the same result: `check`, `target`, `status`
(`up`, `warning`, `down` or `error`), `response_time_ms`, `message`,
`attempts` and `details`. `error` means the input was invalid (bad host,
port outside 1-65535, bad URL) and nothing was run. Exit code: 0 = up,
1 = warning, 2 = down or error.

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
| `netwatch/checks.py` | Ping, port, HTTP, DNS and SSL checks with timeout, retries and validation |
| `netwatch/cli.py` | `python -m netwatch <check>` command line for those checks |
| `netwatch/simulator.py` | Virtual LAN for demos |
| `tests/` | Detection-rule unit tests (no root/network needed) |

## Tests

```bash
python3 -m unittest discover -s tests -v
```
