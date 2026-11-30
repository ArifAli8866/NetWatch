"""Check RTTs and packet counts against recorded-format ping output."""

import unittest
from unittest.mock import patch

from netwatch import platform


class PingParserTests(unittest.TestCase):
    # A distinct hint makes a missed summary visible in the returned counts.
    @patch.object(platform, "IS_WINDOWS", False)
    def test_linux_with_packet_loss(self) -> None:
        output = """64 bytes from 192.0.2.1: icmp_seq=1 ttl=64 time=0.351 ms
64 bytes from 192.0.2.1: icmp_seq=3 ttl=64 time=1.24 ms

--- 192.0.2.1 ping statistics ---
3 packets transmitted, 2 received, 33.3333% packet loss, time 2001ms
"""
        self.assertEqual(platform.parse_ping(output, sent_hint=5), ([0.351, 1.24], 3, 2))

    @patch.object(platform, "IS_WINDOWS", False)
    def test_macos_packets_received_summary(self) -> None:
        output = """64 bytes from 192.0.2.1: icmp_seq=0 ttl=64 time=2.031 ms
64 bytes from 192.0.2.1: icmp_seq=1 ttl=64 time=1.452 ms

--- 192.0.2.1 ping statistics ---
2 packets transmitted, 2 packets received, 0.0% packet loss
round-trip min/avg/max/stddev = 1.452/1.742/2.031/0.290 ms
"""
        self.assertEqual(platform.parse_ping(output, sent_hint=5), ([2.031, 1.452], 2, 2))

    @patch.object(platform, "IS_WINDOWS", True)
    def test_windows_submillisecond_reply_and_timeout(self) -> None:
        output = """Reply from 192.0.2.1: bytes=32 time<1ms TTL=128
Request timed out.
Reply from 192.0.2.1: bytes=32 time=3ms TTL=128

Ping statistics for 192.0.2.1:
    Packets: Sent = 3, Received = 2, Lost = 1 (33% loss),
"""
        self.assertEqual(platform.parse_ping(output, sent_hint=5), ([1.0, 3.0], 3, 2))
