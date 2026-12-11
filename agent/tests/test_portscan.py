"""Exercise service banner collection against loopback TCP services."""

import socket
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from unittest.mock import patch

from netwatch import portscan


@contextmanager
def local_service(response: bytes, *, http: bool = False):
    """Serve one connection on a free local port and return the request bytes."""
    with socket.socket() as listener, ThreadPoolExecutor(max_workers=1) as pool:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        listener.settimeout(3)

        def serve() -> bytes:
            conn, _ = listener.accept()
            with conn:
                request = bytearray()
                if http:
                    conn.settimeout(3)
                    while not request.endswith(b"\r\n\r\n"):
                        chunk = conn.recv(256)
                        if not chunk:
                            break
                        request.extend(chunk)
                conn.sendall(response)
                return bytes(request)

        yield listener.getsockname()[1], pool.submit(serve)


class BannerTests(unittest.TestCase):
    def test_scan_includes_ssh_greeting(self):
        with local_service(b"SSH-2.0-OpenSSH_9.6\r\n") as (port, served):
            with patch.dict(portscan.COMMON_PORTS, {port: "ssh"}):
                results = portscan._py_scan("127.0.0.1", [port])
            self.assertEqual(results[0]["service"], "ssh · SSH-2.0-OpenSSH_9.6")
            served.result()

    def test_http_head_reads_server_header(self):
        reply = b"HTTP/1.0 200 OK\r\nDate: today\r\nsErVeR: Example/1.0\r\n\r\n"
        with local_service(reply, http=True) as (port, served):
            with patch.object(portscan, "HTTP_BANNER_PORTS", {port}):
                self.assertEqual(portscan.grab_banner("127.0.0.1", port), "Example/1.0")
            self.assertEqual(served.result(), b"HEAD / HTTP/1.0\r\n\r\n")

    def test_no_greeting_preserves_open_port_and_service(self):
        with local_service(b"") as (port, served):
            with patch.dict(portscan.COMMON_PORTS, {port: "smtp"}):
                results = portscan._py_scan("127.0.0.1", [port])
            self.assertEqual(results[0]["state"], "open")
            self.assertEqual(results[0]["service"], "smtp")
            served.result()

    def test_binary_mysql_greeting_preserves_service_name(self):
        # MySQL packet header followed by protocol version 10 and server version.
        greeting = b"[\x00\x00\x00\x0a8.0.36\x00"
        with local_service(greeting) as (port, served):
            with patch.dict(portscan.COMMON_PORTS, {port: "mysql"}):
                results = portscan._py_scan("127.0.0.1", [port])
            self.assertEqual(results[0]["state"], "open")
            self.assertEqual(results[0]["service"], "mysql")
            served.result()

    def test_banner_is_printable_and_limited_to_60_characters(self):
        with local_service(b"Hi\x00" + b"x" * 80) as (port, served):
            self.assertEqual(portscan.grab_banner("127.0.0.1", port), "Hi" + "x" * 58)
            served.result()


class UdpReplyTests(unittest.TestCase):
    def test_dns_family_checks_transaction_and_response_flag(self):
        txid = b"AB"
        query = txid + bytes(10)
        reply = txid + b"\x80" + bytes(9)
        for service in ("dns", "mdns", "netbios-ns"):
            with self.subTest(service=service):
                self.assertEqual(portscan._udp_reply_service(service, reply, txid), service)
                for invalid in (query, reply[:3], b"XY" + reply[2:]):
                    self.assertIsNone(portscan._udp_reply_service(service, invalid, txid))

    def test_ntp_requires_complete_server_reply(self):
        reply = b"\x24" + bytes(47)
        self.assertEqual(portscan._udp_reply_service("ntp", reply, b""), "ntp")
        for invalid in (reply[:-1], b"\x23" + reply[1:]):
            self.assertIsNone(portscan._udp_reply_service("ntp", invalid, b""))

    def test_ssdp_extracts_a_printable_bounded_header(self):
        reply = b"HTTP/1.1 200 OK\r\nsErVeR: Linux/5.4\x00 " + b"x" * 80 + b"\r\n\r\n"
        label = portscan._udp_reply_service("ssdp", reply, b"")
        self.assertEqual(label, "ssdp · Linux/5.4 " + "x" * 50)
        self.assertIsNone(portscan._udp_reply_service("ssdp", b"junk", b""))


@contextmanager
def local_udp_service(responder):
    """Serve one UDP datagram on a free local port and return the request bytes."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as server, ThreadPoolExecutor(max_workers=1) as pool:
        server.bind(("127.0.0.1", 0))
        server.settimeout(3)

        def serve() -> bytes:
            request, addr = server.recvfrom(2048)
            reply = responder(request)
            if reply is not None:
                server.sendto(reply, addr)
            return request

        yield server.getsockname()[1], pool.submit(serve)


class UdpProbeTests(unittest.TestCase):
    def test_dns_probe_returns_open_udp_record(self):
        def respond(request: bytes) -> bytes:
            return request[:2] + b"\x81\x80" + request[4:]

        with local_udp_service(respond) as (port, served):
            with patch.dict(portscan.UDP_PROBES, {port: ("dns", portscan.UDP_PROBES[53][1])}):
                result = portscan.udp_probe("127.0.0.1", port, timeout=1.0)
            self.assertEqual(result, {"port": port, "protocol": "udp", "service": "dns", "state": "open"})
            self.assertEqual(served.result(), portscan.UDP_PROBES[53][1])

    def test_junk_or_echoed_query_returns_none(self):
        for responder in (lambda _req: b"not-dns", lambda req: req):
            with local_udp_service(responder) as (port, served):
                with patch.dict(portscan.UDP_PROBES, {port: ("dns", portscan.UDP_PROBES[53][1])}):
                    self.assertIsNone(portscan.udp_probe("127.0.0.1", port, timeout=1.0))
                served.result()

    def test_closed_udp_port_returns_none_without_failing_scan(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.bind(("127.0.0.1", 0))
            closed_port = sock.getsockname()[1]

        with (
            patch.object(portscan, "nmap_available", return_value=False),
            patch.object(portscan, "COMMON_PORTS", {}),
            patch.dict(portscan.UDP_PROBES, {closed_port: ("dns", portscan.UDP_PROBES[53][1])}, clear=True),
        ):
            self.assertIsNone(portscan.udp_probe("127.0.0.1", closed_port, timeout=0.2))
            self.assertEqual(portscan.scan("127.0.0.1"), [])

    def test_ntp_probe_reports_open_on_mode_4_reply(self):
        with local_udp_service(lambda _req: b"\x24" + bytes(47)) as (port, served):
            with patch.dict(portscan.UDP_PROBES, {port: ("ntp", portscan.UDP_PROBES[123][1])}):
                result = portscan.udp_probe("127.0.0.1", port, timeout=1.0)
            self.assertEqual(result, {"port": port, "protocol": "udp", "service": "ntp", "state": "open"})
            self.assertEqual(served.result(), portscan.UDP_PROBES[123][1])

    def test_ssdp_probe_extracts_cleaned_server_header(self):
        reply = b"HTTP/1.1 200 OK\r\nsErVeR: Linux/5.4\x00 UPnP/1.0\r\n\r\n"
        with local_udp_service(lambda _req: reply) as (port, served):
            with patch.dict(portscan.UDP_PROBES, {port: ("ssdp", portscan.UDP_PROBES[1900][1])}):
                result = portscan.udp_probe("127.0.0.1", port, timeout=1.0)
            self.assertEqual(
                result,
                {"port": port, "protocol": "udp", "service": "ssdp · Linux/5.4 UPnP/1.0", "state": "open"},
            )
            self.assertEqual(served.result(), portscan.UDP_PROBES[1900][1])

    def test_scan_appends_udp_results_to_tcp_results(self):
        def respond(request: bytes) -> bytes:
            return request[:2] + b"\x81\x80" + request[4:]

        with local_udp_service(respond) as (port, served):
            tcp_mock = [{"port": port, "protocol": "tcp", "service": "domain", "state": "open"}]
            with (
                patch.object(portscan, "nmap_available", return_value=False),
                patch.object(portscan, "_py_scan", return_value=tcp_mock),
                patch.dict(portscan.UDP_PROBES, {port: ("dns", portscan.UDP_PROBES[53][1])}, clear=True),
            ):
                results = portscan.scan("127.0.0.1")
            self.assertEqual(
                results,
                [
                    {"port": port, "protocol": "tcp", "service": "domain", "state": "open"},
                    {"port": port, "protocol": "udp", "service": "dns", "state": "open"},
                ],
            )
            served.result()
