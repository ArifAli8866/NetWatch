"""Tests for netwatch.checks and netwatch.cli. No real network is used."""

import contextlib
import io
import json
import socket
import ssl
import time
import unittest
import urllib.error
from unittest.mock import patch

from netwatch import checks, cli

RESULT_KEYS = {
    "check", "target", "status", "response_time_ms",
    "message", "attempts", "details",
}


def cert_expiring_in(days: float) -> dict:
    """A getpeercert()-style dict that expires ``days`` from now."""
    when = time.gmtime(time.time() + days * 86400)
    return {"notAfter": time.strftime("%b %d %H:%M:%S %Y GMT", when)}


class ValidationTests(unittest.TestCase):
    def test_valid_hosts(self) -> None:
        for host in ("192.168.1.1", "example.com", "localhost", "::1",
                     "my-host.lab.local", " example.com "):
            self.assertEqual(checks.validate_host(host), host.strip())

    def test_invalid_hosts(self) -> None:
        for host in ("", "   ", None, 5, "999.1.1.1", "-flag", "a..b",
                     "bad host", "evil;rm -rf", "x" * 300, "ex@mple.com"):
            with self.assertRaises(checks.InvalidTarget, msg=repr(host)):
                checks.validate_host(host)

    def test_port_range(self) -> None:
        self.assertEqual(checks.validate_port(1), 1)
        self.assertEqual(checks.validate_port("65535"), 65535)
        for port in (0, 65536, -1, "abc", "", None, 80.5, True):
            with self.assertRaises(checks.InvalidTarget, msg=repr(port)):
                checks.validate_port(port)

    def test_urls(self) -> None:
        for url in ("http://example.com", "https://example.com:8443/a?b=1"):
            self.assertEqual(checks.validate_url(url), url)
        for url in ("", "example.com", "ftp://example.com", "http://",
                    "http://host:99999", "http://exa mple.com",
                    "file:///etc/passwd", "http://bad_host!.com"):
            with self.assertRaises(checks.InvalidTarget, msg=url):
                checks.validate_url(url)


class PortCheckTests(unittest.TestCase):
    def test_open_port_first_try(self) -> None:
        with patch.object(checks, "_connect") as connect:
            result = checks.check_port("192.0.2.5", 22, delay=0)
        connect.assert_called_once_with("192.0.2.5", 22, 5.0)
        self.assertEqual(result["status"], "up")
        self.assertEqual(result["attempts"], 1)
        self.assertEqual(result["target"], "192.0.2.5:22")
        self.assertIsNotNone(result["response_time_ms"])

    def test_retries_then_succeeds(self) -> None:
        with patch.object(checks, "_connect",
                          side_effect=[TimeoutError(), OSError("x"), None]):
            result = checks.check_port("192.0.2.5", 80, delay=0)
        self.assertEqual(result["status"], "up")
        self.assertEqual(result["attempts"], 3)

    def test_down_only_after_all_retries_fail(self) -> None:
        with patch.object(checks, "_connect",
                          side_effect=ConnectionRefusedError()) as connect:
            result = checks.check_port("192.0.2.5", 80, retries=2, delay=0)
        self.assertEqual(connect.call_count, 3)
        self.assertEqual(result["status"], "down")
        self.assertEqual(result["attempts"], 3)
        self.assertIn("connection refused", result["message"])
        self.assertIsNone(result["response_time_ms"])

    def test_zero_retries_means_one_attempt(self) -> None:
        with patch.object(checks, "_connect", side_effect=TimeoutError()):
            result = checks.check_port("192.0.2.5", 80, retries=0)
        self.assertEqual(result["attempts"], 1)
        self.assertEqual(result["status"], "down")

    def test_dns_failure_is_readable(self) -> None:
        with patch.object(checks, "_connect",
                          side_effect=socket.gaierror(-2, "Name unknown")):
            result = checks.check_port("nope.example", 80, retries=0)
        self.assertEqual(result["status"], "down")
        self.assertIn("DNS lookup failed", result["message"])
        self.assertNotIn("Traceback", result["message"])

    def test_invalid_input_makes_no_network_call(self) -> None:
        with patch.object(checks, "_connect") as connect:
            result = checks.check_port("192.0.2.5", 70000)
            bad_host = checks.check_port("bad host", 80)
        connect.assert_not_called()
        self.assertEqual(result["status"], "error")
        self.assertEqual(result["attempts"], 0)
        self.assertIn("out of range", result["message"])
        self.assertEqual(bad_host["status"], "error")

    def test_bad_options_are_rejected(self) -> None:
        for kwargs in ({"timeout": 0}, {"timeout": -1}, {"timeout": "x"},
                       {"retries": -1}, {"retries": 99}, {"retries": 1.5}):
            result = checks.check_port("192.0.2.5", 80, **kwargs)
            self.assertEqual(result["status"], "error", msg=str(kwargs))

    def test_unexpected_exception_does_not_crash(self) -> None:
        with patch.object(checks, "_connect",
                          side_effect=RuntimeError("boom")):
            with self.assertLogs("netwatch.checks", level="ERROR"):
                result = checks.check_port("192.0.2.5", 80, retries=0)
        self.assertEqual(result["status"], "down")
        self.assertIn("unexpected error (RuntimeError)", result["message"])


class PingCheckTests(unittest.TestCase):
    def test_reply(self) -> None:
        with patch.object(checks, "_ping_once", return_value=12.34):
            result = checks.check_ping("192.0.2.1", delay=0)
        self.assertEqual(result["status"], "up")
        self.assertEqual(result["response_time_ms"], 12.3)
        self.assertEqual(result["attempts"], 1)

    def test_no_reply_is_down_after_retries(self) -> None:
        with patch.object(checks, "_ping_once",
                          side_effect=checks.CheckFailed("no reply")) as p:
            result = checks.check_ping("192.0.2.1", retries=2, delay=0)
        self.assertEqual(p.call_count, 3)
        self.assertEqual(result["status"], "down")
        self.assertIn("no reply", result["message"])

    def test_invalid_host(self) -> None:
        result = checks.check_ping("-c 100000 host")
        self.assertEqual(result["status"], "error")

    def test_ping_once_parses_linux_output(self) -> None:
        output = (
            "64 bytes from 192.0.2.1: icmp_seq=1 ttl=64 time=0.351 ms\n"
            "1 packets transmitted, 1 received, 0% packet loss\n"
        )
        with patch.object(checks.plat, "IS_WINDOWS", False), \
                patch.object(checks.plat, "run", return_value=output):
            self.assertEqual(checks._ping_once("192.0.2.1", 1.0), 0.351)

    def test_ping_once_no_reply_and_unknown_host(self) -> None:
        silent = "1 packets transmitted, 0 received, 100% packet loss\n"
        with patch.object(checks.plat, "IS_WINDOWS", False):
            with patch.object(checks.plat, "run", return_value=silent):
                with self.assertRaises(checks.CheckFailed):
                    checks._ping_once("192.0.2.1", 1.0)
            with patch.object(checks.plat, "run",
                              return_value="ping: unknown host nope"):
                with self.assertRaises(socket.gaierror):
                    checks._ping_once("nope", 1.0)
            with patch.object(checks.plat, "run", return_value=""):
                with self.assertRaises(checks.CheckFailed):
                    checks._ping_once("192.0.2.1", 1.0)


class HttpCheckTests(unittest.TestCase):
    def test_ok(self) -> None:
        with patch.object(checks, "_http_get", return_value=(200, "OK")):
            result = checks.check_http("https://example.com", delay=0)
        self.assertEqual(result["status"], "up")
        self.assertEqual(result["details"]["status_code"], 200)
        self.assertEqual(result["message"], "HTTP 200 OK")

    def test_server_error_is_down(self) -> None:
        error = urllib.error.HTTPError(
            "http://x", 503, "Service Unavailable", {}, None
        )
        with patch.object(checks, "_http_get", side_effect=error):
            result = checks.check_http("http://example.com", delay=0)
        self.assertEqual(result["status"], "down")
        self.assertEqual(result["attempts"], 3)
        self.assertIn("HTTP 503 Service Unavailable", result["message"])

    def test_status_400_or_more_returned_directly_is_down(self) -> None:
        with patch.object(checks, "_http_get", return_value=(404, "Nope")):
            result = checks.check_http("http://example.com", retries=0)
        self.assertEqual(result["status"], "down")

    def test_connection_refused_and_dns_errors(self) -> None:
        refused = urllib.error.URLError(ConnectionRefusedError())
        dns = urllib.error.URLError(socket.gaierror(-2, "unknown"))
        for error, text in ((refused, "connection refused"),
                            (dns, "DNS lookup failed")):
            with patch.object(checks, "_http_get", side_effect=error):
                result = checks.check_http("http://example.com", retries=0)
            self.assertEqual(result["status"], "down")
            self.assertIn(text, result["message"])

    def test_ssl_error_is_readable(self) -> None:
        error = urllib.error.URLError(
            ssl.SSLCertVerificationError(1, "certificate verify failed")
        )
        with patch.object(checks, "_http_get", side_effect=error):
            result = checks.check_http("https://example.com", retries=0)
        self.assertEqual(result["status"], "down")
        self.assertIn("SSL certificate problem", result["message"])

    def test_invalid_urls(self) -> None:
        with patch.object(checks, "_http_get") as get:
            for url in ("example.com", "ftp://example.com", "http://"):
                result = checks.check_http(url)
                self.assertEqual(result["status"], "error", msg=url)
        get.assert_not_called()


class DnsCheckTests(unittest.TestCase):
    def test_resolves(self) -> None:
        with patch.object(checks, "_resolve",
                          return_value=["93.184.216.34", "2606::1"]):
            result = checks.check_dns("example.com", delay=0)
        self.assertEqual(result["status"], "up")
        self.assertEqual(result["details"]["addresses"],
                         ["93.184.216.34", "2606::1"])
        self.assertIn("93.184.216.34", result["message"])
        self.assertIsNotNone(result["response_time_ms"])

    def test_resolve_deduplicates_addresses(self) -> None:
        infos = [(2, 1, 6, "", ("1.2.3.4", 0)), (2, 2, 17, "", ("1.2.3.4", 0)),
                 (2, 3, 0, "", ("5.6.7.8", 0))]
        with patch.object(checks.socket, "getaddrinfo", return_value=infos):
            self.assertEqual(checks._resolve("example.com", 1.0),
                             ["1.2.3.4", "5.6.7.8"])

    def test_name_not_found(self) -> None:
        with patch.object(checks, "_resolve",
                          side_effect=socket.gaierror(-2, "unknown")):
            result = checks.check_dns("nope.invalid", delay=0)
        self.assertEqual(result["status"], "down")
        self.assertEqual(result["attempts"], 3)
        self.assertIn("DNS lookup failed", result["message"])

    def test_no_addresses(self) -> None:
        with patch.object(checks, "_resolve", return_value=[]):
            result = checks.check_dns("example.com", retries=0)
        self.assertEqual(result["status"], "down")

    def test_slow_resolver_times_out(self) -> None:
        with self.assertRaises(TimeoutError):
            checks._call_with_timeout(lambda: time.sleep(1), 0.05)
        self.assertEqual(checks._call_with_timeout(lambda: 7, 1.0), 7)

    def test_invalid_host(self) -> None:
        self.assertEqual(checks.check_dns("")["status"], "error")


class SslCheckTests(unittest.TestCase):
    def test_valid_certificate(self) -> None:
        with patch.object(checks, "_fetch_certificate",
                          return_value=cert_expiring_in(60.5)):
            result = checks.check_ssl("example.com", delay=0)
        self.assertEqual(result["status"], "up")
        self.assertEqual(result["details"]["days_remaining"], 60)
        self.assertEqual(result["target"], "example.com:443")

    def test_warns_under_14_days(self) -> None:
        with patch.object(checks, "_fetch_certificate",
                          return_value=cert_expiring_in(5.5)):
            result = checks.check_ssl("example.com", retries=0)
        self.assertEqual(result["status"], "warning")
        self.assertEqual(result["details"]["days_remaining"], 5)
        self.assertIn("5 days", result["message"])

    def test_custom_warn_days(self) -> None:
        with patch.object(checks, "_fetch_certificate",
                          return_value=cert_expiring_in(20.5)):
            ok = checks.check_ssl("example.com", warn_days=14)
            warn = checks.check_ssl("example.com", warn_days=30)
        self.assertEqual(ok["status"], "up")
        self.assertEqual(warn["status"], "warning")

    def test_expired_certificate_is_down(self) -> None:
        error = ssl.SSLCertVerificationError(1, "certificate has expired")
        with patch.object(checks, "_fetch_certificate", side_effect=error):
            result = checks.check_ssl("example.com", retries=0)
        self.assertEqual(result["status"], "down")
        self.assertIn("SSL certificate problem", result["message"])

    def test_missing_or_bad_expiry_date(self) -> None:
        for cert in ({}, {"notAfter": "not a date"}):
            with patch.object(checks, "_fetch_certificate",
                              return_value=cert):
                result = checks.check_ssl("example.com", retries=0)
            self.assertEqual(result["status"], "down")

    def test_connection_refused(self) -> None:
        with patch.object(checks, "_fetch_certificate",
                          side_effect=ConnectionRefusedError()):
            result = checks.check_ssl("example.com", 8443, retries=0)
        self.assertEqual(result["status"], "down")
        self.assertEqual(result["target"], "example.com:8443")

    def test_invalid_input(self) -> None:
        for kwargs in ({"host": "bad host"}, {"host": "a.com", "port": 0},
                       {"host": "a.com", "warn_days": -1}):
            self.assertEqual(checks.check_ssl(**kwargs)["status"], "error")


class ConsistencyTests(unittest.TestCase):
    def test_every_check_returns_the_same_structure(self) -> None:
        with patch.object(checks, "_ping_once", return_value=1.0), \
                patch.object(checks, "_connect"), \
                patch.object(checks, "_http_get", return_value=(200, "OK")), \
                patch.object(checks, "_resolve", return_value=["1.1.1.1"]), \
                patch.object(checks, "_fetch_certificate",
                             return_value=cert_expiring_in(90)):
            results = [
                checks.check_ping("192.0.2.1"),
                checks.check_port("192.0.2.1", 22),
                checks.check_http("http://example.com"),
                checks.check_dns("example.com"),
                checks.check_ssl("example.com"),
                checks.check_ping(""),  # invalid input
            ]
        for result in results:
            self.assertEqual(set(result), RESULT_KEYS)
            self.assertIn(result["status"],
                          {"up", "warning", "down", "error"})
        self.assertEqual([r["check"] for r in results[:5]],
                         ["ping", "port", "http", "dns", "ssl"])


class CliTests(unittest.TestCase):
    def run_cli(self, argv: list[str]) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(argv)
        return code, out.getvalue()

    def test_dns_command(self) -> None:
        with patch.object(checks, "_resolve", return_value=["1.2.3.4"]):
            code, out = self.run_cli(["dns", "example.com"])
        self.assertEqual(code, 0)
        self.assertIn("[UP] dns example.com", out)
        self.assertIn("1.2.3.4", out)

    def test_ssl_command_warning_exit_code(self) -> None:
        with patch.object(checks, "_fetch_certificate",
                          return_value=cert_expiring_in(3.5)):
            code, out = self.run_cli(["ssl", "example.com"])
        self.assertEqual(code, 1)
        self.assertIn("[WARNING]", out)

    def test_port_down_with_json_and_options(self) -> None:
        with patch.object(checks, "_connect",
                          side_effect=ConnectionRefusedError()) as connect:
            code, out = self.run_cli(
                ["port", "192.0.2.5", "22", "--retries", "0",
                 "--timeout", "2", "--json"]
            )
        self.assertEqual(code, 2)
        self.assertEqual(connect.call_count, 1)
        data = json.loads(out)
        self.assertEqual(data["status"], "down")
        self.assertEqual(data["attempts"], 1)

    def test_invalid_input_exit_code(self) -> None:
        code, out = self.run_cli(["port", "192.0.2.5", "99999"])
        self.assertEqual(code, 2)
        self.assertIn("invalid input", out)

    def test_http_and_ping_commands(self) -> None:
        with patch.object(checks, "_http_get", return_value=(200, "OK")):
            self.assertEqual(self.run_cli(["http", "http://a.com"])[0], 0)
        with patch.object(checks, "_ping_once", return_value=2.0):
            self.assertEqual(self.run_cli(["ping", "192.0.2.1"])[0], 0)


if __name__ == "__main__":
    unittest.main()
