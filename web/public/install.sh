#!/usr/bin/env bash
# NetWatch agent installer.  Usage:
#   curl -fsSL https://<your-app>/install.sh | NETWATCH_API_KEY=<key> bash
# On a big (campus/office) network, also set the part you may monitor:
#   curl -fsSL https://<your-app>/install.sh | NETWATCH_API_KEY=<key> NETWATCH_SUBNET=10.0.5.0/24 bash
# Extra agent options can follow:  ... | NETWATCH_API_KEY=<key> bash -s -- --simulate
set -euo pipefail

SERVER="${NETWATCH_SERVER:-https://netwatch-beige.vercel.app}"
KEY="${NETWATCH_API_KEY:-}"
DIR="${NETWATCH_DIR:-$HOME/netwatch-agent}"
SUBNET="${NETWATCH_SUBNET:-}"

say() { printf '\033[1;36m›\033[0m %s\n' "$*"; }
err() { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; }

[ -n "$KEY" ] || { err "NETWATCH_API_KEY is not set. Copy the full command from the dashboard Settings page."; exit 1; }
command -v python3 >/dev/null || { err "python3 is required (sudo apt install python3 python3-venv)."; exit 1; }
command -v curl    >/dev/null || { err "curl is required."; exit 1; }
command -v nmap    >/dev/null || say "note: 'nmap' not found — using the built-in Python port scanner (install nmap for faster SYN/service scans)."

say "Downloading the NetWatch agent from $SERVER …"
mkdir -p "$DIR"
curl -fsSL "$SERVER/netwatch-agent.tar.gz" -o "$DIR/agent.tar.gz"
tar -xzf "$DIR/agent.tar.gz" -C "$DIR" --strip-components=1
rm -f "$DIR/agent.tar.gz"

say "Setting up a Python environment …"
python3 -m venv "$DIR/.venv"
# shellcheck disable=SC1091
. "$DIR/.venv/bin/activate"
pip install -q --upgrade pip >/dev/null 2>&1 || true
pip install -q -r "$DIR/requirements.txt"

cat > "$DIR/start.sh" <<START
#!/usr/bin/env bash
# Start the NetWatch agent. Run with sudo for full features (packet capture, attack
# detection and blocking). Without sudo it still does discovery, latency and port scans.
cd "\$(dirname "\$0")"
. .venv/bin/activate 2>/dev/null || true
exec env NETWATCH_SERVER="$SERVER" NETWATCH_API_KEY="$KEY" ${SUBNET:+NETWATCH_SUBNET="$SUBNET"} \\
  "\$(command -v python3)" netwatch_agent.py "\$@"
START
chmod +x "$DIR/start.sh"

say "Installed to $DIR"
say "Starting the agent now (basic mode). Press Ctrl+C to stop."
say "For full features later, run:  sudo $DIR/start.sh"
echo
exec env NETWATCH_SERVER="$SERVER" NETWATCH_API_KEY="$KEY" ${SUBNET:+NETWATCH_SUBNET="$SUBNET"} python3 "$DIR/netwatch_agent.py" "$@"
