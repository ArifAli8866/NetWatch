# NetWatch user guide

NetWatch monitors a local network from a computer running the agent. The web
dashboard displays what that agent sees. Run the agent on a network you own or
have permission to monitor.

## Create your account

1. Open your NetWatch dashboard and select **Get started**. You can also go directly to `/signup` on the dashboard's host.
2. Enter your name, email address, and a password of at least eight characters. Select **Create account**.
3. When **Overview** opens, select **Connect agent**. Your account has its own workspace and agent key. Keep the key and the copied install command private.

If you already have an account, select **Sign in**. If the server has disabled
sign-up, ask your team lead for access.

## Connect the agent

Use a computer connected to the LAN you want to monitor. In **Connect agent**,
choose its operating system and copy the command shown. For a local or preview
dashboard, set `NETWATCH_SERVER` to your dashboard's base URL before running the
installer. On Linux and macOS, put `NETWATCH_SERVER=https://your-dashboard-host`
after the pipe alongside `NETWATCH_API_KEY`. On Windows, set
`$env:NETWATCH_SERVER = 'https://your-dashboard-host'` in the same PowerShell
window. For a local install, use `http://localhost:3000` if the agent and web app
run on the same machine.

- **Linux.** Install Python 3.10+ with `venv` and `curl`, then paste the Linux command into a terminal. The installer starts basic monitoring. To enable packet capture, per-device traffic, live detection, and firewall actions, stop the first agent with `Ctrl+C` and run `sudo -E ~/netwatch-agent/start.sh`.
- **Windows.** Install Python 3.10+, open PowerShell, and paste the Windows command. For firewall blocking, stop the agent with `Ctrl+C`, open PowerShell as Administrator, and run `& "$env:USERPROFILE\netwatch-agent\start.cmd"` or the launcher path printed by the installer.
- **macOS.** Install Python 3.10+ and use the macOS command in Terminal with `curl`. The agent supports discovery, latency, port scans, and interface bandwidth. Restart it later with `~/netwatch-agent/start.sh`.

Return to **Connect agent** and look for **Connected** under **Agent status**.
Check that the host, interface, and subnet match the machine and network you
intend to monitor. Keep the agent running for live updates.

## Read the dashboard

- **Overview** shows agent status, online device counts, bandwidth, latency, and recent alerts. Start here to check whether the workspace has fresh data.
- **Devices** lists discovered hosts and their status. Select a device for uptime, per-device traffic, latency, open ports, and related alerts. You can name it, add tags, or mark a known device as trusted.
- **Traffic** shows interface throughput, top devices, protocol counts, jitter, and packet loss over the selected time range.
- **Topology** shows the discovered gateway and devices. Use it to see which hosts the agent has found.
- **Alerts** lists detections. Filter by status, type, severity, or search text, review the source and severity, then acknowledge or resolve the alert as appropriate.
- **Defence** shows blocked addresses, gateway ARP protection, and command history. Check history for the result of a block, unblock, or protection command.
- **Diagnostics** opens the **Tools** page. Run a ping, traceroute, DNS lookup, speed test, or port scan from the agent and check **Recent runs** for the result.
- **Reports** downloads devices, alerts, latency, bandwidth, and ports as CSV. Use the print button and your browser's **Save as PDF** option for a report PDF.
- **Connect agent** has the install command, agent key, and most recent check-in.
- **Settings** shows appearance, account information, network agent details, and whether email alerts are configured.

## Block an attacker

1. Open **Alerts** or **Devices** and verify the source IP. Blocking runs on the agent computer's firewall and can interrupt that computer's access to the target. The agent refuses to block its own address or its gateway.
2. Run the agent with `sudo` on Linux or as Administrator on Windows. Open **Defence**, enter the address under **Block an attacker**, and select **Block**. Firewall blocking is available on Linux and Windows.
3. Wait for **Command history** to show the action completed and check that the IP appears under **Blocked addresses**. For a failed command, read its result and check the agent's permissions. Use **Unblock** beside the address to undo the block.

## Enable gateway ARP protection

On a Linux agent running with `sudo`, wait for the gateway to appear in
**Defence**. Verify the displayed gateway IP and MAC address against your router's
details before enabling protection. In **Gateway ARP protection**, choose
**Enable protection** and wait for the command to complete. The agent pins the
gateway's IP-to-MAC mapping on its own machine so an ARP reply cannot replace
it. Use **Disable protection** to remove the entry, such as before replacing the
router.

## Troubleshooting

### The agent is offline or waiting

- Check that the agent process is still running and read its terminal output. The dashboard treats an agent as offline when its last check-in is 90 seconds old.
- Check that the agent machine can reach the dashboard URL and that `NETWATCH_SERVER` points to the same dashboard you signed in to. A successful `/api/health` check confirms web and database connectivity. Agent connectivity also requires a successful signed check-in.
- For `401` errors, copy the current key from **Connect agent** in that workspace and check that the agent machine's clock is synchronized. Restart the agent after correcting its configuration.

### The agent is connected but per-device traffic is empty

- In basic mode, the agent can show interface totals. Per-device traffic, protocol counts, and packet-based attack detection require live packet capture on a Linux agent with `sudo`.
- Stop the basic agent and run `sudo -E ~/netwatch-agent/start.sh`. Check that the agent is on the correct interface, packet capture is enabled, and the monitored device generates traffic visible from that interface. Give the charts a few sampling intervals to update.
