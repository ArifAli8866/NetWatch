# NetWatch

**A web-based network monitoring and defence dashboard.**
CN Lab Project · Group 10 · FAST NUCES Peshawar

NetWatch shows the live state of a local area network (LAN) in one dashboard. It
discovers the devices on the network, shows which are up or down, measures
latency and packet loss, scans open ports, charts bandwidth over time, and
detects and responds to common network attacks (ARP spoofing, port scans,
SYN/ICMP floods, rogue DHCP and unknown devices).

The project turns the protocols studied in the Computer Networks course (ARP,
ICMP, TCP, UDP, DNS, DHCP, HTTP) into a working tool.

---

## How it fits together

NetWatch has two parts, because a website hosted on Vercel cannot send ARP or
ping packets into a private network — only a machine on that network can.

```
  Local network (LAN)                              Cloud (Vercel + Neon)
 ┌──────────────────────┐                        ┌────────────────────────┐
 │  LAN devices         │                        │  Dashboard (Next.js)   │
 │  (PCs, phones, …)    │   results (HTTPS,      │  status, charts, alerts│
 │        ▲             │   HMAC-signed)         │        ▲               │
 │        │ ARP/ICMP/TCP│ ─────────────────────► │  API routes            │
 │  NetWatch agent      │ ◄───────────────────── │        │               │
 │  (Python: Scapy,     │   block / tool commands│  Neon PostgreSQL       │
 │   psutil)            │                        │  (Drizzle ORM)         │
 └──────────────────────┘                        └────────────────────────┘
```

- **`web/`** — the Next.js dashboard and API (deploys to Vercel; data in Neon PostgreSQL).
- **`agent/`** — the Python agent that scans the LAN and applies defence actions.

The agent uploads results every few seconds, signed with an API key. The
dashboard reads them and sends back `Block` / tool commands, which the agent
collects on its next check-in.

---

## Quick start (local, no cloud needed)

You can run the whole thing on one machine. With no `DATABASE_URL`, the web app
uses an **embedded PostgreSQL** (PGlite) stored in `web/.data/pglite`, so you don't even
need a database to try it.

### 1. Web app

```bash
cd web
npm install
cp .env.example .env.local
# generate secrets:
printf 'AUTH_SECRET=%s\n'    "$(openssl rand -hex 32)" >> .env.local
printf 'AGENT_API_KEY=%s\n'  "$(openssl rand -hex 24)" >> .env.local
npm run dev
```

Open <http://localhost:3000> and sign in with the seeded admin account
(`ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env.local`, which `.env.example` sets to
`admin@netwatch.local` / `change-me`; if `ADMIN_PASSWORD` is unset, it defaults
to `netwatch123`), or create your own account on the sign-up page.

**Every account is a private workspace.** It has its own personal agent key
(shown on *Connect agent* and in *Settings*), its own devices, alerts and
defence commands, and full control over them. Agents report to whichever
account's key they use, so nobody can see or block anything on someone else's
network. The optional server-wide `AGENT_API_KEY` is only kept for older agents
and reports to the first administrator's workspace.

### 2. See it with data — the simulator

No lab network handy? The agent can generate a **realistic simulated LAN**,
including occasional attacks, and back-fill a day of history:

```bash
cd agent
pip install -r requirements.txt           # scapy, psutil
export NETWATCH_SERVER=http://localhost:3000
export NETWATCH_API_KEY=<personal key from Connect agent, or AGENT_API_KEY from web/.env.local>
python3 netwatch_agent.py --simulate --backfill 24
```

Within a few seconds the dashboard fills with devices, charts and alerts.

### 3. Monitor a real network

Run the agent on a Linux, Windows, or macOS computer connected to the LAN you own,
or paste the one-line installer from **Connect agent**:

```bash
cd agent
sudo -E NETWATCH_SERVER=http://localhost:3000 \
        NETWATCH_API_KEY=<key> \
        python3 netwatch_agent.py
```

On Linux, root (`sudo`) enables ARP sweeps, packet capture (attack detection),
iptables firewall blocking, and gateway ARP pinning. Without root (and on
macOS/Windows), core monitoring still works — discovery, latency, built-in
port scanning (no `nmap` required; install `nmap` only if you want OS/Nmap
scans), bandwidth, and diagnostics — and firewall blocking works on Windows when
PowerShell is run as Administrator.

---

## Deploying to the cloud (Vercel + Neon)

1. **Neon** — create a project and copy its connection string.
2. **Vercel** — import the repo, set the **Root Directory** to `web`, and add the
   environment variables from `web/.env.example`:
   - `DATABASE_URL` (Neon), `AUTH_SECRET`, `AGENT_API_KEY`, `ADMIN_EMAIL`,
     `ADMIN_PASSWORD`, `CRON_SECRET`, and the optional `SMTP_*` (alerts are emailed to each account's own address).
3. Deploy. The app **creates its own tables on first start** (no manual
   migration step), and hourly rollups + retention cleanup run via Vercel Cron
   (`web/vercel.json`, daily at `03:00 UTC`) as well as opportunistically every hour
   when telemetry arrives (`/api/cron/rollup`).
4. On the dashboard **Connect agent** (or **Settings**) page, copy the server URL and
   personal API key into the agent's environment and start it on the LAN.

The database schema can also be managed with Drizzle directly:
`npm run db:push` (apply schema) or `npm run db:generate` (new migration).

---

## Features

| Area | What you get |
| --- | --- |
| **Devices** | Auto-discovered inventory (IP, MAC, vendor via OUI, hostname), online/offline status, 24-hour uptime, trusted-device list, custom names and tags. |
| **Latency** | Min/avg/max RTT, jitter and packet loss to each device, the gateway and the internet, charted over time. |
| **Ports** | Built-in TCP/UDP port scanner (optional Nmap XML support); risky ports (Telnet, FTP, SMB, RDP, …) flagged with an explanation. |
| **Traffic** | Interface throughput, per-device top talkers, protocol distribution (TCP/UDP/ICMP/DNS/HTTP/ARP). |
| **Alerts** | ARP spoofing, port scans, SYN floods, ICMP floods, unknown devices and rogue DHCP — with severity, source and email notifications. |
| **Defence** | One-click firewall blocking (iptables on Linux, Windows Firewall on Windows), gateway ARP pinning, trusted list, full command history. |
| **Tools** | Ping, traceroute, DNS lookup and an internet speed test, run from the agent inside the LAN. |
| **More** | Network topology map, CSV exports, a printable PDF report, and private per-account workspaces. |

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the data model, API and
detection rules, and [`agent/README.md`](agent/README.md) for the agent.

---

## Tech stack

Next.js (React, TypeScript) · Tailwind CSS · Recharts · Auth.js · Drizzle ORM ·
Neon PostgreSQL / PGlite · Vercel · Python (Scapy, psutil) · iptables / Windows Firewall.

## Testing

```bash
cd agent && python3 -m compileall -q netwatch netwatch_agent.py && python3 -m unittest discover -s tests -v
cd web   && npx eslint src tests --max-warnings=0 && npx next typegen && npx tsc --noEmit && npm test && npm run build
```

## Ethical use

NetWatch is for networks you own or have written permission to test. Attack
**detection** runs passively. Do not use it to attack networks you do not own;
test detection only against your own devices on an isolated lab network or a
mobile hotspot, never on the university network.
