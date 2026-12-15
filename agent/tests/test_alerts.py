"""Unit tests for netwatch.alerts."""

import json
import os
import unittest
from unittest.mock import patch

from netwatch import alerts, checks, monitor


class AlertsTests(unittest.TestCase):
    def test_send_alert_logs_without_webhook(self) -> None:
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("NETWATCH_ALERT_WEBHOOK", None)
            with self.assertLogs("netwatch.alerts", level="INFO") as logs:
                alerts.send_alert("Router", "DOWN", "Router is DOWN")
                alerts.send_alert("Router", "UP", "Router is back UP")
        self.assertTrue(any("ALERT [DOWN] Router" in line for line in logs.output))
        self.assertTrue(any("ALERT [UP] Router" in line for line in logs.output))

    def test_monitor_default_alert_fn_uses_alerts_module(self) -> None:
        self.assertIs(monitor.default_alert_fn(), alerts.send_alert)

    def test_send_alert_posts_to_webhook_when_configured(self) -> None:
        captured = {}

        class FakeResp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return b"ok"

        def fake_urlopen(req, timeout=10):
            captured["url"] = req.full_url
            captured["timeout"] = timeout
            captured["body"] = json.loads(req.data.decode("utf-8"))
            return FakeResp()

        with (
            patch.dict(os.environ, {"NETWATCH_ALERT_WEBHOOK": "https://hooks.example.com/alert"}),
            patch.object(alerts.urllib.request, "urlopen", side_effect=fake_urlopen),
        ):
            alerts.send_alert("Web", "DOWN", "Web is DOWN")
        self.assertEqual(captured["url"], "https://hooks.example.com/alert")
        self.assertEqual(captured["timeout"], 10)
        self.assertEqual(captured["body"], {"device": "Web", "status": "DOWN", "message": "Web is DOWN"})

    def test_invalid_webhook_url_raises(self) -> None:
        with patch.dict(os.environ, {"NETWATCH_ALERT_WEBHOOK": "ftp://bad.example.com"}):
            with self.assertRaises(checks.InvalidTarget):
                alerts.send_alert("Web", "DOWN", "Web is DOWN")
