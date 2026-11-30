# Team tasks — round 1

Each member improves **the module they own in the proposal (section 8)**. Each task touches
**different files**, so the six PRs can be merged in any order without conflicts.

**How to work:** follow [CONTRIBUTING.md](../CONTRIBUTING.md): branch, code, checks, PR.
Every task has a GitHub issue assigned to you; put `Closes #<issue>` in your PR.

| # | Member | GitHub | Module (proposal) | Task | Issue |
|---|---|---|---|---|---|
| 1 | Arif Ali (lead) | `ArifAli8866` | Detection rules, defence, deployment | Windows Firewall blocking + review/merge all PRs | [#1](https://github.com/ArifAli8866/NetWatch/issues/1) |
| 2 | Muhammad Farhan | `Farhan3557` | Device discovery, up/down status | Stop devices flapping online/offline | [#2](https://github.com/ArifAli8866/NetWatch/issues/2) |
| 3 | Muhammad Ahmed Asim | `mahmedasim` | Latency, packet loss, port scanning | Service banners on open ports + ping parser tests | [#3](https://github.com/ArifAli8866/NetWatch/issues/3) |
| 4 | Muhammad Bilal | `Muhammadbilal727` | Bandwidth capture, charts | Per-device traffic chart | [#4](https://github.com/ArifAli8866/NetWatch/issues/4) |
| 5 | Gohar Abbas | `gohar-abbas-13` | Dashboard pages, alert screens, testing detection | Better Alerts page + more detection tests | [#5](https://github.com/ArifAli8866/NetWatch/issues/5) |
| 6 | Abubakar Liaqat | `VoidSardar` | Database, API routes, testing, docs | Health-check API + API and user docs | [#6](https://github.com/ArifAli8866/NetWatch/issues/6) |

**Round 2**

| # | Member | GitHub | Module (proposal) | Task | Issue |
|---|---|---|---|---|---|
| 7 | Muhammad Ahmed Asim | `mahmedasim` | Latency, packet loss, port scanning | UDP service probes (DNS, NTP, NetBIOS, SSDP, mDNS) | [#11](https://github.com/ArifAli8866/NetWatch/issues/11) |

**Deadline:** _set by the team lead_. Suggested merge order: 6, 2, 3, 1, 4, 5 (any order works).

---

## Task 1 — Windows Firewall blocking · `ArifAli8866`

**Why:** blocking only works on Linux (`iptables`). On Windows the agent should use the
built-in Windows Defender Firewall, so *Block* on the Defence page works there too.

**Files:** `agent/netwatch/defence.py`, `agent/netwatch/platform.py`, `agent/tests/test_defence.py` (new)

**Do:**
1. In `platform.py` add `IS_WINDOWS`-aware helpers (or reuse the existing OS check) for
   firewall commands.
2. In `defence.py`, when on Windows, make `block(ip)` run
   `netsh advfirewall firewall add rule name="NetWatch block <ip>" dir=in action=block remoteip=<ip>`
   (and a matching `dir=out` rule), `unblock(ip)` delete both rules by name, and `blocked_ips()`
   list them (`netsh advfirewall firewall show rule name=all`, filter names starting with `NetWatch block`).
3. Keep Linux behaviour exactly as it is. Root/Administrator check: on Windows use
   `ctypes.windll.shell32.IsUserAnAdmin()`.
4. Tests: mock `subprocess.run` and check the exact commands built for block/unblock on both OSes.

**Done when:** tests pass on Linux CI, a block from the dashboard on a Windows agent (run as
Administrator) shows the rule in *Windows Defender Firewall → Inbound rules*, and unblock removes it.

**Also (lead):** review every PR, ask for changes when needed, and **Squash and merge** when green.

---

## Task 2 — Stop devices flapping online/offline · `Farhan3557`

**Why:** phones and laptops on Wi-Fi often miss one ARP/ping sweep (power saving), so they
flip to *offline* and back, which spoils uptime charts. A device should only be reported
offline after it has missed **2 sweeps in a row**.

**Files:** `agent/netwatch/presence.py` (new), `agent/tests/test_presence.py` (new),
`agent/netwatch_agent.py` (only the discovery block, around `found = discovery.discover(...)`)

**Do:**
1. Create `PresenceTracker` in `presence.py`:
   ```python
   class PresenceTracker:
       def __init__(self, grace_sweeps: int = 2): ...
       def update(self, found: dict[str, str]) -> dict[str, str]:
           """found: ip -> mac from this sweep. Returns ip -> mac of devices to report
           as online: everything found now, plus devices missed fewer than grace_sweeps times."""
   ```
   Track misses per MAC (IPs can change). Reset the counter when the device is seen again.
2. In `netwatch_agent.py`, create one tracker in `__init__` and pass the sweep result through
   `tracker.update(found)` before building the `devices` payload.
3. Tests: seen → missed once (still online) → missed twice (offline); IP change keeps the
   same device; reappearing resets the counter.

**Done when:** tests pass, and with the simulator or a real phone, a single missed sweep
no longer shows the device offline on the Devices page.

---

## Task 3 — Service banners + ping parser tests · `mahmedasim`

**Why:** the port list shows a guessed service name from the port number. Reading the
service's greeting ("banner") shows what is really running, e.g. `OpenSSH_9.6` on port 22.
The ping parser that feeds latency, jitter and loss also has no tests yet.

**Files:** `agent/netwatch/portscan.py`, `agent/tests/test_portscan.py` (new), `agent/tests/test_latency.py` (new)

**Do:**
1. In `portscan.py` add `grab_banner(ip, port, timeout=1.0) -> str | None`: connect, read up to
   256 bytes; for HTTP ports (80, 8080, 8000, 3000) send `HEAD / HTTP/1.0\r\n\r\n` and take the
   `Server:` header. Return a short, printable string (strip control characters, max 60 chars).
2. In the built-in scanner (`_py_scan`), when a port is open, put the banner in `service`
   (e.g. `ssh · OpenSSH_9.6`), falling back to the current name.
3. `test_portscan.py`: start a tiny local TCP server in a thread that sends
   `SSH-2.0-OpenSSH_9.6\r\n`, scan it, and assert the banner. Also test the HTTP `Server:` case.
4. `test_latency.py`: feed sample Linux, macOS and Windows `ping` outputs to
   `platform.parse_ping` and assert the RTT list, sent and received counts, including a
   case with packet loss.

**Done when:** tests pass, and a scan from the Diagnostics page shows banners on the device page.

---

## Task 4 — Per-device traffic chart · `Muhammadbilal727`

**Why:** the device page shows only a 24-hour total. A chart of download/upload per hour
shows *when* a device uses the network.

**Files:** `web/src/lib/queries.ts` (add a new function at the end only),
`web/src/components/charts.tsx` (add a new component at the end only),
`web/src/app/dashboard/devices/[id]/page.tsx`

**Do:**
1. `getDeviceTraffic(id: number, hours = 24)` in `queries.ts`: group `bandwidth_samples` for this
   device by hour; return `{ t, down, up }` in **bits per second** (bytes × 8 ÷ seconds), like
   `getBandwidthSeries`. Check that the device belongs to `currentUid()` first, and return `[]` if not.
2. `DeviceTrafficChart` in `charts.tsx`: stacked area or bars with the same colours and
   tooltip style as `BandwidthChart`. Use `formatBitsShort` from `lib/net.ts` for the axis.
3. Add a card "Traffic (24 h)" to the device page with the chart and an empty state
   (`<Empty title="No traffic captured yet" />`) when there is no data.

**Done when:** lint, types and build pass; with the simulator running, the device page shows
hourly bars and the empty state looks right for a device with no traffic.

---

## Task 5 — Better Alerts page + more detection tests · `gohar-abbas-13`

**Why:** the status/type filter links on the Alerts page are broken (they point to `/alerts`
instead of `/dashboard/alerts`), and there is no way to filter by severity or search.

**Files:** `web/src/app/dashboard/alerts/page.tsx`,
`web/src/lib/queries.ts` (only the `getAlerts` function), `agent/tests/test_detector.py`

**Do:**
1. Fix the `href` helper so every filter link goes to `/dashboard/alerts?...` and keeps the other
   active filters.
2. Add a **severity** filter (`all / critical / high / medium / low`) and a **search box** (a GET form
   with `name="q"`) matching the message, source IP or MAC. Add `severity` and `q` options to
   `getAlerts`; keep the `userId` filter. Use `ilike` from drizzle for the search.
3. Show the count of open alerts per severity above the table (you can use `getAlertCounts`).
4. In `test_detector.py`, add tests: ICMP below the threshold → no alert; a trusted MAC
   claiming 3 IPs → no `arp_spoof`; a rogue DHCP **ACK** (not only an offer) → `rogue_dhcp`;
   a port scan of fewer ports than the threshold → no alert.

**Done when:** every filter link works and can be combined (status + type + severity + search),
the new tests pass, and lint, types and build pass.

---

## Task 6 — Health-check API + docs · `VoidSardar`

**Why:** an uptime monitor or the team can check that the site and database are healthy, and
the agent API should be documented for the report.

**Files:** `web/src/app/api/health/route.ts` (new), `docs/API.md` (new), `docs/USER_GUIDE.md` (new)

**Do:**
1. `GET /api/health` returns JSON `{ ok, db: "up" | "down", latencyMs, version, time }`: run
   `select 1` through `getDb()` and time it. Return status 200 when the database is up and 503
   when it is not. No login needed, and never include secrets or user data.
2. `docs/API.md`: document `POST /api/agent/ingest`, `GET/POST /api/agent/commands`,
   `GET /api/health`, `GET /api/export/[kind]`. Cover request and response JSON, and the
   signature headers (`X-NetWatch-Key-Id`, `X-NetWatch-Timestamp`, `X-NetWatch-Signature` =
   HMAC-SHA256 over `timestamp.body`). Read `web/src/lib/agent-auth.ts`, `web/src/lib/ingest.ts`
   and `agent/netwatch/api.py`.
3. `docs/USER_GUIDE.md`: sign up, connect the agent (Linux/Windows/macOS), read each page,
   block an attacker, ARP protection, troubleshooting (agent offline, no traffic without sudo).

**Done when:** `curl https://<preview-url>/api/health` returns `ok: true`, and both docs are
clear enough for someone new to follow.

---

## Task 7 — UDP service probes · `mahmedasim`

**Why:** the port scanner only checks TCP. Many important LAN services run on **UDP** — DNS, NTP, NetBIOS, SSDP/UPnP, mDNS — so they never appear on the device page. A UDP port can't be "connected" to; it only counts as open when the service answers a correctly formed request.

**Files:** `agent/netwatch/portscan.py`, `agent/tests/test_portscan.py` (only these two)

**Do:**
1. In `portscan.py` add `UDP_PROBES: dict[int, tuple[str, bytes]]` — port → (service name, request bytes) for:
   - 53 `dns` — a standard query for `.` / type NS (12-byte header + question)
   - 123 `ntp` — 48-byte NTP v3 client request (first byte `0x1b`)
   - 137 `netbios-ns` — NBSTAT query for `*`
   - 1900 `ssdp` — `M-SEARCH * HTTP/1.1` with `ST: ssdp:all`, `MAN: "ssdp:discover"`, `MX: 1`
   - 5353 `mdns` — query for `_services._dns-sd._udp.local` PTR
2. Add `udp_probe(ip, port, timeout=1.0) -> dict | None`: send the probe, wait for one reply. Return `{"port", "protocol": "udp", "service", "state": "open"}` only if a reply arrives **and looks valid** (e.g. DNS reply has the same transaction ID and the QR bit set; NTP reply is 48+ bytes with mode 4). No reply or ICMP unreachable (`ConnectionRefusedError`) → `None`.
3. For SSDP, put the `SERVER:` header in the service like Task 3 does (`ssdp · Linux/5.4 UPnP/1.0 …`), max 60 printable characters.
4. In `scan()`, after the TCP scan, run the UDP probes in parallel (small `ThreadPoolExecutor`) and append the results. Works the same with or without nmap; never needs root.
5. Tests in `test_portscan.py`: a loopback UDP server thread that answers like DNS → detected as `udp/53`-style result; one that echoes junk → `None`; a closed port → `None`; NTP mode-4 reply → open; the SSDP `SERVER:` header is extracted. Patch `UDP_PROBES` ports to the test server's free port like the TCP tests do.

**Done when:** tests pass, and a scan from the Diagnostics page lists e.g. `53/udp dns` on your router's device page.

**Explain in the demo:** why a UDP scan needs a real protocol request, and why "no reply" can't be told apart from "filtered".
