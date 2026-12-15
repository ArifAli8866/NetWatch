#!/usr/bin/env bash
# Convenience launcher for the NetWatch agent.
set -euo pipefail
cd "$(dirname "$0")"
if [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${NETWATCH_API_KEY:?Set NETWATCH_API_KEY (see the dashboard Connect agent page)}"
PY=python3
if [ -x .venv/bin/python3 ]; then PY=.venv/bin/python3; fi
exec sudo -E "$PY" netwatch_agent.py "$@"
