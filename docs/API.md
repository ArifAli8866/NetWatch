# NetWatch API

Use the dashboard URL as the base URL, with HTTPS for deployed instances.
The Python agent uses the signed routes below to send data and receive commands.
The health route is public. CSV downloads use the signed-in browser session.

## Signing agent requests

Copy the personal agent key from **Connect agent**. A personal key has the form
`<key-id>.<secret>`. Use the whole key as the HMAC secret.

- `X-NetWatch-Key-Id` is the part before the first dot. It identifies the workspace.
- `X-NetWatch-Timestamp` is the current Unix time in seconds, as a string. The server accepts up to five minutes of clock skew in either direction.
- `X-NetWatch-Signature` is the lowercase hexadecimal HMAC-SHA256 digest of the UTF-8 string `timestamp.body`, using the exact timestamp header and request body. Sign an empty body for `GET /api/agent/commands`, so the input ends with a dot.
- Use `Content-Type: application/json` for POST requests. Serialize the body once, then sign and send that same string. Whitespace changes the signature.

Installations configured with a legacy server-wide `AGENT_API_KEY` can omit
`X-NetWatch-Key-Id` and sign with that key. Those requests go to the first
administrator's workspace. Use a personal key for a regular agent install.

The signed routes return HTTP `401` with an `error` string for failed
authentication. For example, `{"error":"bad signature"}` can indicate a
mismatched key or a body that changed after signing.

## `POST /api/agent/ingest`

Send an agent check-in, optionally with a batch of network measurements. Each
top-level field is optional. `{}` records a heartbeat. These are the accepted
fields.

- `ts` is an ISO 8601 sample time with a timezone for historical imports. It must be less than eight days old and at most one minute in the future. Omit it for live samples.
- `agent` can include `hostname`, `iface`, `subnet`, `gateway_ip`, `ip`, `version`, and `mode`. `ip` can be `null`.
- `devices` holds up to 4,096 device objects with `ip` and `mac`. Optional fields include `vendor`, `hostname`, `up` (defaults to `true`), and `is_gateway`. With a non-empty device list, `full_sweep: true` marks omitted devices down. Leave it off for a partial list.
- `latency` holds samples with `target`, `loss` (a percentage from 0 to 100), and optional `ip`, `rtt_min`, `rtt_avg`, `rtt_max`, and `jitter`. RTT and jitter are in milliseconds.
- `ports` holds scans with an `ip` and a `ports` array. Each port has a `port` number from 1 to 65,535, optional `service`, `protocol` (defaults to `tcp`), and `state` (defaults to `open`).
- `bandwidth` can contain `iface` with `bytes_in`, `bytes_out`, `interval_s`, and optional `name`, plus a `devices` array with `ip`, `bytes_in`, and `bytes_out`. With no `iface` sample, the device interval comes from `bandwidth.interval_s` and defaults to five seconds.
- `protocols` contains integer counts for `tcp`, `udp`, `icmp`, `dns`, `http`, `arp`, and `other`. Omitted counts default to zero.
- `alerts` holds alert objects with `type` and `message`. Optional fields are `severity` (`low`, `medium`, `high`, or `critical`, default `medium`), `src_ip`, `src_mac`, and `target`. Supported types are `arp_spoof`, `port_scan`, `syn_flood`, `icmp_flood`, `unknown_device`, and `rogue_dhcp`.

Example request body for a heartbeat with one device and one latency sample.

```json
{
  "agent": { "hostname": "lab-agent", "iface": "eth0", "mode": "unprivileged" },
  "devices": [{ "ip": "192.0.2.10", "mac": "02:00:00:00:00:10", "up": true }],
  "latency": [{ "target": "192.0.2.10", "rtt_avg": 2.4, "loss": 0 }]
}
```

HTTP `200` confirms the batch was accepted and returns the workspace's trusted
MAC addresses, blocked IP addresses, and pending command count.

```json
{
  "ok": true,
  "trusted_macs": ["02:00:00:00:00:10"],
  "blocked_ips": [],
  "pending_commands": 1
}
```

HTTP `400` returns `{"error":"invalid JSON"}` if the body cannot be parsed, or
`{"error":"invalid payload","issues":[...]}` with validation details.

## `GET /api/agent/commands`

Poll without a body. The server returns up to 20 pending commands in ascending
ID order and marks them `running`. An empty queue returns `{"commands":[]}`.

Example HTTP `200` body.

```json
{
  "commands": [{ "id": 42, "type": "ping", "target": "192.0.2.10", "params": {} }]
}
```

`target` and `params` can be `null`. The agent handles `block`, `unblock`,
`arp_protect`, `arp_unprotect`, `ping`, `traceroute`, `dns`, `speedtest`, and
`scan` commands.

## `POST /api/agent/commands`

Report the outcome of a previously collected command. Send the integer `id`, a
boolean `ok` indicating whether it ran successfully, and an optional JSON
`result` with details for that command type.

```json
{ "id": 42, "ok": false, "result": { "error": "Permission denied" } }
```

HTTP `200` returns `{"ok":true}` when the result was recorded, even when the
command itself failed. HTTP `400` returns an `invalid JSON` or `invalid payload`
error. HTTP `404` returns `{"error":"unknown or already finished command"}` if the ID
does not belong to a pending/running command in the authenticated workspace.

## `GET /api/health`

Send a plain GET without login, signing headers, or a body. The route opens the
configured database through `getDb()` and runs `SELECT 1`. `latencyMs` is the
elapsed time in whole milliseconds, including database initialization if needed.
`version` is the web app's package version. `time` is an ISO 8601 UTC timestamp.
Responses are marked `Cache-Control: no-store`.

HTTP `200` means the database responded.

```json
{ "ok": true, "db": "up", "latencyMs": 12, "version": "0.1.0", "time": "2026-12-12T12:00:00.000Z" }
```

HTTP `503` means database initialization or the query failed.

```json
{ "ok": false, "db": "down", "latencyMs": 350, "version": "0.1.0", "time": "2026-12-12T12:00:00.000Z" }
```

Use `curl -i https://your-preview-host/api/health` with the preview hostname, or
`curl -i http://localhost:3000/api/health` for a local server. In Windows
PowerShell, use `curl.exe`.

## `GET /api/export/[kind]`

Sign in and use **Reports**, or open `/api/export/devices` in the signed-in
browser. The request has no body and uses the session cookie.

- `devices` exports the workspace's device inventory.
- `alerts` exports the workspace's alerts, newest first.
- `latency` and `bandwidth` export samples from the last seven days.
- `ports` exports the latest recorded port scan results for the workspace's devices.

HTTP `200` returns `text/csv; charset=utf-8` as an attachment named
`netwatch-<kind>-YYYY-MM-DD.csv`. An export with no rows has an empty body.
HTTP `401` returns plain text `Unauthorized`. An unsupported kind returns
HTTP `404` with plain text `Unknown export`.
