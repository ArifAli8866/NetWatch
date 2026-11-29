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
