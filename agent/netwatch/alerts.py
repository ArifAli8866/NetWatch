"""Alert delivery for the standalone monitoring engine (`netwatch monitor`).

Provides ``send_alert(device, status, message)`` consumed by
``netwatch.monitor.default_alert_fn()``. Logs every alert and, when
``NETWATCH_ALERT_WEBHOOK`` is set to an http(s) URL, posts JSON to it.
"""

from __future__ import annotations

import json
import logging
import os
import urllib.request

from . import checks

log = logging.getLogger("netwatch.alerts")


def send_alert(device: str, status: str, message: str) -> None:
    """Log an alert and forward it to ``NETWATCH_ALERT_WEBHOOK`` if set."""
    if str(status).upper() == "DOWN":
        log.warning("ALERT [%s] %s: %s", status, device, message)
    else:
        log.info("ALERT [%s] %s: %s", status, device, message)

    webhook = os.getenv("NETWATCH_ALERT_WEBHOOK", "").strip()
    if not webhook:
        return
    url = checks.validate_url(webhook)
    body = json.dumps({"device": device, "status": status, "message": message}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={"Content-Type": "application/json", "User-Agent": "netwatch-agent/1.0"},
    )
    with urllib.request.urlopen(req, timeout=10) as resp:
        resp.read()
