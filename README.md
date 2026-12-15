# NetWatch

**A full-stack local network monitoring, topology, diagnostics, and active defence dashboard.**
**CN Lab Project · Group 10 · FAST NUCES Peshawar**

- **Live Web App:** <https://netwatch-beige.vercel.app>
- **Health Endpoint:** <https://netwatch-beige.vercel.app/api/health>
- **Repository:** <https://github.com/ArifAli8866/NetWatch>

NetWatch turns core Computer Networks protocols (**ARP, ICMP, TCP, UDP, DNS, DHCP, HTTP/HTTPS**) into an operational LAN visibility and security platform. A lightweight Python agent inside the local network continuously discovers devices, tracks latency/jitter/loss, captures traffic metrics, and detects attacks in real time—syncing securely over HMAC-signed HTTPS to a Next.js + PostgreSQL control plane.

---

## Architecture

A cloud-hosted web app on Vercel cannot send raw ARP/ICMP packets into a private LAN (`192.168.x.x` / `10.x.x.x`). NetWatch splits collection and presentation across two cooperating tiers:

```text
  Local Network (LAN)                              Cloud / Self-Hosted Server
 ┌───────────────────────────┐                    ┌──────────────────────────────┐
 │  LAN Hosts & Gateway      │                    │  Next.js Dashboard & API     │
 │  (PCs, phones, IoT, …)    │   HTTPS + HMAC-    │  Overview, Topology, Tools,  │
 │           ▲               │   SHA256 telemetry │  Defence, Posture Audit      │
 │           │ ARP/ICMP/TCP  │ ─────────────────► │              ▲               │
 │  NetWatch Python Agent    │ ◄───────────────── │              │               │
 │  (Scapy, psutil, nmap)    │   Queued block /   │  Neon PostgreSQL / PGlite    │
 │  Linux · Windows · macOS  │   ARP / diag cmds  │  (Drizzle ORM + hourly cron) │
 └───────────────────────────┘                    └──────────────────────────────┘
```

- **Agent (`agent/`):** Multi-platform Python collector (`Linux`, `Windows`, `macOS`) supporting both privileged packet-capture mode and unprivileged fallback discovery/latency/port scans, plus a realistic LAN simulator (`--simulate`).
- **Control Plane (`web/`):** Server-rendered **Next.js 16** (App Router, React 19, TypeScript, Tailwind CSS v4) application with **Auth.js** per-user private workspaces, **Drizzle ORM** schema bootstrapping, **Server Actions**, hourly rollup/retention maintenance (`/api/cron/rollup`), and automated defence policies.

---

## Features

| Area | Capabilities |
| --- | --- |
| **Devices & Liveness** | Auto-discovery via ARP sweeps (`sudo`) or unprivileged ICMP + OS ARP table + TCP liveness probing (`agent/netwatch/presence.py`) to eliminate stale ARP entries. Includes OUI vendor resolution, reverse DNS hostnames, 24-hour uptime strip, custom names/tags, and trusted device management. |
| **Traffic & Performance** | Interface upload/download throughput charts, top talkers, protocol mix donut (`TCP`, `UDP`, `ICMP`, `DNS`, `HTTP`, `ARP`), per-device traffic history, latency/jitter trends, and packet-loss bars across selectable time ranges (`15m`, `1h`, `6h`, `24h`, `7d`). |
| **Interactive Topology** | Live gateway-to-device SVG map with **Radial** and **Grouped** cluster modes, link health color-coding (latency & loss), risky-port indicators, search/status filtering, pan & zoom controls, and an inline node inspector with **Trust**, **Scan ports**, and **Timed Block** actions. |
| **Threat Detection** | Real-time rules on packet capture & server ingest: **ARP spoofing**, **Port scan**, **SYN flood**, **ICMP flood**, **Rogue DHCP**, and **Unknown untrusted device** alerts with cooldown deduplication, severity filtering, optional SMTP notifications, and CSV export. |
| **Active Defence & Auto-Quarantine** | OS firewall blocking (`iptables` on Linux with `sudo`, Windows Defender Firewall as Administrator), protected-IP guardrails (refuses to block the agent host or gateway), MAC lookup enrichment, **Timed Quarantine** durations (`Permanent`, `15m`, `1h`, `24h`) with automatic expiration, command deduplication, **Auto-Quarantine Playbooks** for severe alerts, and **Gateway ARP pinning**. |
| **Security Posture & Baseline Drift** | Live **0–100 security score and A–F grade** surfacing risky open ports, unpinned gateway ARP, untrusted hosts, and severe alerts—plus captured **Baseline Snapshots** that detect new devices, missing devices, IP-to-MAC changes, and newly opened risky ports. |
| **Visual Diagnostics** | Queue diagnostics from the dashboard agent inside the LAN: **Traceroute** hop RTT waterfall + timeouts, structured **DNS** answer tables + resolver status badges, **Ping** packet/RTT stat cards, **Speed test** metrics, built-in **Port scan** risk annotations, and collapsible raw CLI output. |
| **Reports & Multi-Tenant Workspaces** | Private isolated workspaces per user account with unique personal HMAC agent keys, 5-dataset CSV exports (`devices`, `alerts`, `ports`, `latency`, `bandwidth`), print-ready PDF summary reports, `⌘K` spotlight command palette, light/dark/system themes, and a responsive edge-to-edge desktop + mobile-friendly dashboard UI. |

---

## Dashboard Routes

| Route | Purpose |
| --- | --- |
| `/` | Public product landing page |
| `/login` · `/signup` | Account sign-in and workspace registration |
| `/dashboard` | Live network health score, device composition, KPIs, Security Posture strip, bandwidth/latency charts, top talkers, and recent alerts |
| `/dashboard/devices` | Searchable, filterable host inventory table/cards and `/dashboard/devices/[id]` per-device telemetry & port drill-down |
| `/dashboard/traffic` | Throughput curves, top bandwidth consumers, protocol distribution, jitter, and packet loss |
| `/dashboard/topology` | Interactive radial/grouped LAN topology canvas and node action inspector |
| `/dashboard/alerts` | Filterable detection feed (`open`, `acknowledged`, `resolved`) with one-click Ack/Resolve/Block actions and rule reference |
| `/dashboard/defence` | Gateway ARP pinning, manual/timed IP blocking, Auto-Quarantine Playbook config, Security Posture & Baseline Drift audit, blocked host list, and command history |
| `/dashboard/tools` | Remote Ping, Traceroute, DNS lookup, Port scan, Speed test runner, speed history chart, and visual run results |
| `/dashboard/reports` | CSV downloads and printable PDF executive summary |
| `/dashboard/setup` | Copy-paste Linux, Windows, and macOS agent installer scripts & live check-in monitor |
| `/dashboard/settings` | Account management, password update, theme switch, personal agent key rotation, and SMTP alert status |

---

## Repository Structure

```text
NetWatch/
├── agent/                                  # Python LAN sensor, simulator, detector & CLI monitor
│   ├── netwatch_agent.py                   # Agent loop, HMAC uploads, command polling & simulator mode
│   ├── netwatch/                           # Discovery, latency, presence, portscan, detector, defence, tools, monitor CLI
│   ├── tests/                              # Python unit tests (225 tests)
│   ├── requirements.txt                    # scapy, psutil
│   └── .env.example
├── web/                                    # Next.js 16 dashboard, REST APIs, Server Actions & Drizzle schema
│   ├── src/app/                            # Pages, Server Actions, /api/* endpoints & CSS tokens
│   ├── src/components/                     # Sidebar/drawer, charts, UI primitives, security posture, visual tool cards
│   ├── src/lib/                            # DB/PGlite setup, ingest pipeline, defence engine, security audit, topology layout
│   ├── public/                             # install.sh & install.ps1 agent installers
│   ├── scripts/                            # embed-migration & agent bundler build helpers
│   ├── tests/                              # Web integration & unit test suites (43 tests across 7 suites)
│   ├── vercel.json                         # Daily rollup cron (/api/cron/rollup at 03:00 UTC)
│   └── .env.example
├── docs/                                   # ARCHITECTURE.md, API.md, USER_GUIDE.md, TEAM_TASKS.md
├── .github/workflows/                      # CI (agent Python tests, PowerShell 5.1 check, web lint/types/test/build) & Deploy
├── CONTRIBUTING.md
├── NetWatch-CN-Lab-Project-Proposal (1).pdf
└── README.md
```

---

## Quick Start (Local Development — No Cloud Database Required)

With `DATABASE_URL` left empty in development, NetWatch automatically runs an **embedded PostgreSQL (PGlite)** database in `web/.data/pglite` and creates its schema on startup.

### 1. Start the Web App

```bash
cd web
npm install
cp .env.example .env.local

# Generate local session and legacy agent secrets:
printf 'AUTH_SECRET=%s\n'   "$(openssl rand -hex 32)" >> .env.local
printf 'AGENT_API_KEY=%s\n' "$(openssl rand -hex 24)" >> .env.local

npm run dev
```

Open <http://localhost:3000> and sign in with the seeded administrator account from `.env.local` (`ADMIN_EMAIL` / `ADMIN_PASSWORD`, defaulting to `admin@netwatch.local` / `change-me`), or create a private workspace on `/signup`.

### 2. Populate Sample Telemetry Immediately (Simulator Mode)

No lab network nearby? Run the agent in `--simulate` mode to synthesize a realistic virtual LAN, occasional security events, and 24 hours of historical metrics:

```bash
cd agent
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

export NETWATCH_SERVER=http://localhost:3000
export NETWATCH_API_KEY=<your personal key from Connect agent / Settings>
python3 netwatch_agent.py --simulate --backfill 24
```

---

## Monitoring a Real LAN

Run the agent on any computer connected to the local network you want to observe (or copy the pre-filled command directly from **Connect agent** in your dashboard):

- **Linux (one-line installer):**

  ```bash
  curl -fsSL https://netwatch-beige.vercel.app/install.sh | \
    NETWATCH_SERVER=https://netwatch-beige.vercel.app \
    NETWATCH_API_KEY=<personal-key> bash
  ```

  For packet capture, per-device bandwidth, live attack detection, iptables blocking, and gateway ARP pinning, run with `sudo`:

  ```bash
  sudo -E ~/netwatch-agent/start.sh
  ```

- **Windows (PowerShell):**

  ```powershell
  $env:NETWATCH_SERVER="https://netwatch-beige.vercel.app"; $env:NETWATCH_API_KEY="<personal-key>"; irm https://netwatch-beige.vercel.app/install.ps1 | iex
  ```

  Run PowerShell **as Administrator** to allow Windows Defender Firewall block/unblock rules (`NetWatch block <ip>`).

- **macOS:** Uses the same `curl -fsSL .../install.sh | ... bash` installer for discovery, latency, port scans, and interface throughput.

### Agent CLI Flags & Standalone Checks

Key flags for `netwatch_agent.py` (all also configurable via `NETWATCH_*` env vars):
- `--server URL`, `--api-key KEY`
- `--iface`, `--subnet`, `--gateway` (override network auto-detection)
- `--tick N` (upload interval in seconds, default `5`)
- `--simulate`, `--backfill H` (synthetic LAN & backfill history)
- `--no-sniff`, `--no-portscan`, `--syn-rate`, `--icmp-rate`, `--portscan-ports`, `-v`

The agent package also exposes standalone CLI diagnostics and a JSON-configured monitor (`agent/README.md`):

```bash
cd agent
python3 -m netwatch ping 192.168.1.1
python3 -m netwatch port 192.168.1.10 22
python3 -m netwatch dns example.com
python3 -m netwatch monitor -c monitor.example.json --once
```

---

## Cloud Deployment (Vercel + Neon PostgreSQL)

1. Provision a PostgreSQL database in **Neon** and copy the connection string.
2. Import this repository into **Vercel** with **Root Directory** set to `web`.
3. Configure environment variables matching `web/.env.example`:

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Cloud / Prod | Neon PostgreSQL connection string (leave blank locally to use PGlite) |
| `AUTH_SECRET` | Yes | Auth.js session signing key (`openssl rand -hex 32`) |
| `AGENT_API_KEY` | Optional/Legacy | Server-wide fallback HMAC secret; per-user keys work out of the box |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Seed Admin | Initial admin login created automatically on startup |
| `CRON_SECRET` | Recommended | Protects `GET /api/cron/rollup` triggered by Vercel Cron (`web/vercel.json`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | Sends email notifications on high/critical alerts |

---

## Computer Networks Concepts Applied

- **Data Link Layer (L2):** ARP request/reply sweeps, MAC address resolution, OUI vendor lookup, ARP spoofing detection, and static ARP gateway pinning.
- **Network Layer (L3):** CIDR subnet calculation, ICMP sweeps, round-trip latency/jitter/loss telemetry, and multi-hop traceroute path visualization.
- **Transport Layer (L4):** TCP SYN/ACK handshake analysis, SYN flood detection, active TCP port liveness probes, and TCP/UDP port scanning with risky-service auditing.
- **Application Layer (L7):** HTTP/HTTPS telemetry transport authenticated via HMAC-SHA256 replay-protected signatures, DNS resolution analytics, DHCP rogue-server detection, and OS firewall automation (`iptables` / Windows Firewall).

---

## Testing & Quality Checks

Run the complete local verification suite:

```bash
# Python agent compilation & unit tests (225 tests)
cd agent
python3 -m compileall -q netwatch netwatch_agent.py
python3 -m unittest discover -s tests -v

# Web linting, route type generation, TypeScript, tests (43 tests / 7 suites) & production build
cd ../web
npx eslint src tests --max-warnings=0
npx next typegen
npx tsc --noEmit
npm test
npm run build
```

---

## Further Documentation

- [System Architecture & Database Schema](docs/ARCHITECTURE.md)
- [REST API & Agent Protocol Reference](docs/API.md)
- [Dashboard & Operations User Guide](docs/USER_GUIDE.md)
- [Python Agent & Monitoring CLI Reference](agent/README.md)
- [Contributing & Team Task Workflows](CONTRIBUTING.md)

---

## Ethical Use

NetWatch is built exclusively for monitoring and defending networks you own or have explicit written authorization to inspect. Passive packet capture and diagnostic probes should only be tested on authorized lab environments or personal hotspots—never run active scans or firewall blocks on shared university or public infrastructure.
