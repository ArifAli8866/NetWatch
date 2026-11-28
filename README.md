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
 │   Nmap, psutil)      │                        │  (Drizzle ORM)         │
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
uses an **embedded PostgreSQL** (PGlite) stored in `web/.data`, so you don't even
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
(`ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env.local`, default
`admin@netwatch.local` / `change-me`), or create your own account on the
sign-up page.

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
export NETWATCH_API_KEY=<the AGENT_API_KEY from web/.env.local>
python3 netwatch_agent.py --simulate --backfill 24
```

Within a few seconds the dashboard fills with devices, charts and alerts.

### 3. Monitor a real network

Run the agent as **root** on a Linux machine connected to the LAN you own:

```bash
cd agent
sudo NETWATCH_SERVER=http://localhost:3000 \
     NETWATCH_API_KEY=<key> \
     python3 netwatch_agent.py
```

Root is required for ARP sweeps, packet capture (attack detection) and firewall
blocking. Without root the agent still works in a reduced mode (ICMP ping sweep,
latency, port scans) and says so. Install `nmap` for port scanning
(`sudo apt install nmap`).

---

## Deploying to the cloud (Vercel + Neon)

1. **Neon** — create a project and copy its connection string.
2. **Vercel** — import the repo, set the **Root Directory** to `web`, and add the
   environment variables from `web/.env.example`:
   - `DATABASE_URL` (Neon), `AUTH_SECRET`, `AGENT_API_KEY`, `ADMIN_EMAIL`,
     `ADMIN_PASSWORD`, `CRON_SECRET`, and the optional `SMTP_*` (alerts are emailed to each account's own address).
3. Deploy. The app **creates its own tables on first start** (no manual
   migration step), and the hourly rollup runs via Vercel Cron (`vercel.json`).
4. On the dashboard **Settings** page, copy the server URL and API key into the
   agent's environment and start it on the LAN.

The database schema can also be managed with Drizzle directly:
`npm run db:push` (apply schema) or `npm run db:generate` (new migration).

---

## Features

| Area | What you get |
| --- | --- |
| **Devices** | Auto-discovered inventory (IP, MAC, vendor via OUI, hostname), online/offline status, 24-hour uptime, trusted-device list, custom names and tags. |
| **Latency** | Min/avg/max RTT, jitter and packet loss to each device, the gateway and the internet, charted over time. |
| **Ports** | TCP port scans with Nmap; risky ports (Telnet, FTP, SMB, RDP, …) flagged with an explanation. |
| **Traffic** | Interface throughput, per-device top talkers, protocol distribution (TCP/UDP/ICMP/DNS/HTTP/ARP). |
| **Alerts** | ARP spoofing, port scans, SYN floods, ICMP floods, unknown devices and rogue DHCP — with severity, source and email notifications. |
| **Defence** | One-click firewall blocking (iptables), gateway ARP pinning, trusted list, full command history. |
| **Tools** | Ping, traceroute, DNS lookup and an internet speed test, run from the agent inside the LAN. |
| **More** | Network topology map, CSV exports, a printable PDF report, and private per-account workspaces. |

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the data model, API and
detection rules, and [`agent/README.md`](agent/README.md) for the agent.

---

## Tech stack

Next.js (React, TypeScript) · Tailwind CSS · Recharts · Auth.js · Drizzle ORM ·
Neon PostgreSQL · Vercel · Python (Scapy, Nmap, psutil) · iptables.

## Testing

```bash
cd agent && python3 -m unittest discover -s tests   # detection-rule unit tests
cd web   && npm run lint && npx tsc --noEmit         # web app checks
```

## Ethical use

NetWatch is for networks you own or have written permission to test. Attack
**detection** runs passively. Do not use it to attack networks you do not own;
test detection only against your own devices on an isolated lab network or a
mobile hotspot, never on the university network.
