# NetWatch architecture

## Data flow

1. The agent runs on a Linux machine in the LAN and repeats its checks on a schedule.
2. Each batch of results is POSTed to `/api/agent/ingest` as JSON over HTTPS,
   signed with `HMAC-SHA256(AGENT_API_KEY, "<timestamp>.<body>")`. Requests older
   than 5 minutes are rejected (replay protection).
3. The API validates the payload (Zod) and stores it in PostgreSQL (Drizzle ORM).
4. The dashboard is server-rendered and auto-refreshes every few seconds.
5. When an admin presses **Block** (or enables ARP protection, or runs a tool),
   a row is inserted into `actions`. The agent polls `/api/agent/commands`,
   runs the command, and reports the result back.

## Database tables

| Table | Contents |
| --- | --- |
| `devices` | IP, MAC, vendor, hostname, name, tags, trusted/blocked/gateway flags, status, first/last seen |
| `status_checks` | Per-device up/down samples (for uptime %) |
| `latency_samples` | Per-target RTT min/avg/max, jitter, loss |
| `port_scans` | Per-device open ports, service, risky flag |
| `bandwidth_samples` | Interface and per-device bytes in/out |
| `protocol_samples` | Protocol packet counts (TCP/UDP/ICMP/DNS/HTTP/ARP/other) |
| `alerts` | Attack type, severity, source, target, status, count |
| `actions` | Block/unblock/ARP/tool commands and their results |
| `users` | Login accounts and roles (admin/viewer) |
| `settings` | Agent status, ARP-protection state, rollup bookkeeping |

To keep the free database tier small, raw `latency_samples` and
`bandwidth_samples` older than 24h are summarised into hourly rows and deleted
(hourly Vercel Cron → `/api/cron/rollup`).

## API routes

| Route | Auth | Purpose |
| --- | --- | --- |
| `POST /api/agent/ingest` | agent HMAC | Receive a batch of results |
| `GET /api/agent/commands` | agent HMAC | Fetch pending commands |
| `POST /api/agent/commands` | agent HMAC | Report a command result |
| `GET /api/cron/rollup` | `CRON_SECRET` | Hourly data rollup |
| `GET /api/export/[kind]` | user session | CSV export (devices, alerts, ports, latency, bandwidth) |
| `/api/auth/*` | — | Auth.js (credentials login) |

Dashboard mutations (block, trust, tools, users…) are **Server Actions**
guarded by `requireAdmin()`. Viewers get read-only access.

## Detection rules (agent, `netwatch/detector.py`)

| Attack | Rule |
| --- | --- |
| ARP spoofing | The MAC of a known IP (especially the gateway) changes, or one MAC claims ≥3 IPs |
| Port scan | One source hits ≥20 distinct ports on a host within 10s |
| SYN flood | ≥100 SYN/s to a host with <20% completed handshakes |
| ICMP flood | ≥50 echo-requests/s to a host |
| Rogue DHCP | A DHCP offer/ack from a server other than the gateway |
| Unknown device | A new MAC not on the trusted list joins (detected server-side) |

Trusted devices are excluded from scan/flood alerts, and each alert type has a
cool-down to avoid duplicates. Thresholds are configurable via `--syn-rate`,
`--icmp-rate`, `--portscan-ports`.

## Computer Networks concepts covered

- **Data link:** ARP, MAC addressing (discovery, ARP-spoof detection, ARP pinning)
- **Network:** IP/CIDR subnetting, ICMP (sweeps, latency, loss, traceroute)
- **Transport:** TCP handshake, TCP/UDP ports (port scanning, SYN-flood detection)
- **Application:** HTTP/HTTPS + REST (agent↔server), DNS, DHCP (rogue-DHCP detection)
- **Security:** packet filtering (firewall), packet sniffing
- **Performance:** throughput, delay, jitter, loss (bandwidth & latency charts)
