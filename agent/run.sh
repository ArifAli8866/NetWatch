#!/usr/bin/env bash
# Convenience launcher for the NetWatch agent.
set -euo pipefail
cd "$(dirname "$0")"
if [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${NETWATCH_API_KEY:?Set NETWATCH_API_KEY (see the dashboard Settings page)}"
exec sudo -E python3 netwatch_agent.py "$@"
