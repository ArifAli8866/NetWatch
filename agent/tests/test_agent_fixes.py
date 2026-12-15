"""Regression tests for cross-platform, validation, error-handling, and agent fixes."""

import http.client
import io
import os
import subprocess
import unittest
from unittest.mock import patch

from netwatch import api, checks, config, defence, discovery, netinfo, platform as plat, portscan, tools
from netwatch.monitor_config import ConfigError, parse_config


class PlatformAndNetinfoTests(unittest.TestCase):
    def test_platform_run_includes_stderr_for_dns_failures(self) -> None:
        proc = subprocess.CompletedProcess(["ping"], 2, stdout="", stderr="ping: bad.invalid: Name or service not known\n")
        with patch.object(plat.subprocess, "run", return_value=proc):
            out = plat.run(["ping", "bad.invalid"])
        self.assertIn("Name or service not known", out)

    def test_windows_default_gateway_parses_ipv4_after_ipv6(self) -> None:
        ipconfig_out = (
            "Ethernet adapter Ethernet:\n"
            "   Default Gateway . . . . . . . . . : fe80::1%12\n"
            "                                       192.168.1.1\n"
        )
        with patch.object(plat, "IS_WINDOWS", True), patch.object(plat, "run", return_value=ipconfig_out):
            self.assertEqual(plat.default_gateway(), "192.168.1.1")

    def test_vendor_for_handles_windows_hyphens_and_bad_input(self) -> None:
        self.assertEqual(netinfo.vendor_for("08-00-27-aa-bb-cc"), netinfo.vendor_for("08:00:27:aa:bb:cc"))
        self.assertIn("Oracle VirtualBox", netinfo.vendor_for("08-00-27-aa-bb-cc") or "")
        self.assertIsNone(netinfo.vendor_for(""))
        self.assertIsNone(netinfo.vendor_for("zz:zz:zz:11:22:33"))


class ValidationAndSecurityTests(unittest.TestCase):
    def test_checks_reject_ipv6_zone_ids_and_nan(self) -> None:
        self.assertEqual(checks.check_ping("fe80::1%eth0;id")["status"], "error")
        self.assertEqual(checks.check_port("192.0.2.1", 80, timeout=float("nan"))["status"], "error")

    def test_monitor_config_enforces_max_bounds(self) -> None:
        for extra in ({"timeout": 500}, {"retries": 99}, {"interval": float("inf")}):
            data = {"devices": [{"name": "gw", "type": "ping", "host": "192.168.1.1"}], **extra}
            with self.assertRaises(ConfigError):
                parse_config(data)

    def test_defence_rejects_reserved_ipv4_and_ipv6_and_cleans_mac_rules(self) -> None:
        for bad in ("127.0.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::1"):
            with patch.object(plat, "is_admin", return_value=True):
                with self.assertRaises(ValueError):
                    defence.block(bad)

        calls = []

        def fake_run(cmd):
            calls.append(cmd)
            if cmd[:2] == ["iptables", "-C"] or cmd[:3] == ["iptables", "-n", "-L"]:
                return subprocess.CompletedProcess(cmd, 1, "", "")
            if cmd[:2] == ["iptables", "-D"]:
                return subprocess.CompletedProcess(cmd, 0 if calls.count(cmd) == 1 else 1, "", "")
            return subprocess.CompletedProcess(cmd, 0, "", "")

        with (
            patch.object(plat, "IS_WINDOWS", False),
            patch.object(plat, "IS_LINUX", True),
            patch.object(plat, "is_admin", return_value=True),
            patch.object(defence, "_run", fake_run),
        ):
            defence.block("192.168.1.50", "aa:bb:cc:dd:ee:ff")
            res = defence.unblock("192.168.1.50")
        self.assertGreaterEqual(res["rules_removed"], 2)
        self.assertIn(["iptables", "-D", "NETWATCH", "-m", "mac", "--mac-source", "aa:bb:cc:dd:ee:ff", "-j", "DROP"], calls)

    def test_portscan_rejects_none_and_option_targets(self) -> None:
        for bad in (None, "", "-Pn", "not-an-ip"):
            with self.assertRaises(ValueError):
                portscan.scan(bad)  # type: ignore[arg-type]


class ApiConfigAndDiscoveryTests(unittest.TestCase):
    def test_api_handles_bad_json_and_http_exception(self) -> None:
        client = api.Api("http://localhost:3000/", "key.secret")
        self.assertEqual(client.server, "http://localhost:3000")

        class BadJsonResp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return b"<html>not json</html>"

        with patch.object(api.urllib.request, "urlopen", return_value=BadJsonResp()):
            with self.assertRaises(api.ApiError):
                client.commands()

        with patch.object(api.urllib.request, "urlopen", side_effect=http.client.BadStatusLine("bad")):
            with self.assertRaises(api.ApiError):
                client.ingest({})

    def test_config_ignores_invalid_numeric_env_vars(self) -> None:
        with patch.dict(os.environ, {"NETWATCH_TICK": "", "NETWATCH_SYN_RATE": "bad"}):
            self.assertEqual(config._env_float("NETWATCH_TICK", 5.0), 5.0)
            self.assertEqual(config._env_int("NETWATCH_SYN_RATE", 100), 100)

    def test_discovery_does_not_fallback_when_arp_succeeds_empty(self) -> None:
        import ipaddress

        net = ipaddress.ip_network("192.168.1.0/24")
        with (
            patch.object(netinfo, "is_root", return_value=True),
            patch.object(discovery, "arp_sweep", return_value={}),
            patch.object(discovery, "ping_sweep") as ping_fn,
        ):
            found = discovery.discover(net, "eth0", "192.168.1.10", "aa:bb:cc:dd:ee:10")
        ping_fn.assert_not_called()
        self.assertEqual(found, {"192.168.1.10": "aa:bb:cc:dd:ee:10"})

    def test_tools_resolver_ignores_ipv6_and_malformed_lines(self) -> None:
        content = "nameserver\nnameserver ::1\nnameserver 1.1.1.1\n"
        with patch("builtins.open", return_value=io.StringIO(content)):
            self.assertEqual(tools._resolver(), "1.1.1.1")

    def test_simulate_refuses_to_block_own_ip_and_gateway(self) -> None:
        from netwatch_agent import Agent

        agent = Agent(config.Config(server="http://localhost:3000", api_key="k", simulate=True))
        for protected in (agent.gateway, agent.own_ip):
            with self.assertRaises(ValueError):
                agent.execute({"id": 99, "type": "block", "target": protected, "params": {}})
