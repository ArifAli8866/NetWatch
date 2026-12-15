"""Feeds crafted packets into the detection rules (no root or network needed).

    python3 -m unittest discover -s tests -v
"""

import ipaddress
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from scapy.layers.dhcp import BOOTP, DHCP  # noqa: E402
from scapy.layers.inet import ICMP, IP, TCP, UDP  # noqa: E402
from scapy.layers.l2 import ARP, Ether  # noqa: E402

from netwatch.config import Config  # noqa: E402
from netwatch.detector import Detector  # noqa: E402

GW, GW_MAC = "192.168.1.1", "aa:aa:aa:aa:aa:01"
ATK, ATK_MAC = "192.168.1.66", "bb:bb:bb:bb:bb:66"
VICTIM = "192.168.1.20"


def make():
    cfg = Config(server="x", api_key="x")
    d = Detector(cfg, ipaddress.ip_network("192.168.1.0/24"), GW, "192.168.1.10")
    d.learn({GW: GW_MAC, ATK: ATK_MAC, VICTIM: "cc:cc:cc:cc:cc:20"})
    return d


def feed(d, pkt):
    """Serialise and re-parse, exactly like a packet arriving from the wire."""
    d._on_packet(Ether(bytes(pkt)))


def types(d):
    d._evaluate()
    return [a["type"] for a in d.collect()[2]]


class DetectorTests(unittest.TestCase):
    def test_port_scan(self):
        d = make()
        for port in range(1, 40):
            feed(d, Ether() / IP(src=ATK, dst=VICTIM) / TCP(dport=port, flags="S"))
        self.assertIn("port_scan", types(d))

    def test_normal_browsing_is_not_a_scan(self):
        d = make()
        for i in range(30):
            feed(d, Ether() / IP(src=VICTIM, dst=f"142.250.0.{i}") / TCP(dport=443, flags="S"))
        self.assertEqual(types(d), [])

    def test_syn_flood(self):
        d = make()
        for i in range(300):
            feed(d, Ether() / IP(src=ATK, dst=VICTIM) / TCP(sport=1000 + i, dport=80, flags="S"))
        self.assertIn("syn_flood", types(d))

    def test_completed_handshakes_are_not_a_flood(self):
        d = make()
        for i in range(150):
            feed(d, Ether() / IP(src=ATK, dst=VICTIM) / TCP(sport=1000 + i, dport=80, flags="S"))
            feed(d, Ether() / IP(src=ATK, dst=VICTIM) / TCP(sport=1000 + i, dport=80, flags="A"))
        self.assertNotIn("syn_flood", types(d))

    def test_icmp_flood(self):
        d = make()
        for _ in range(120):
            feed(d, Ether() / IP(src=ATK, dst=VICTIM) / ICMP(type=8))
        self.assertIn("icmp_flood", types(d))

    def test_arp_spoof_of_gateway(self):
        d = make()
        feed(d, Ether(src=ATK_MAC) / ARP(op=2, psrc=GW, hwsrc=ATK_MAC, pdst=VICTIM))
        alerts = d.collect()[2]
        self.assertEqual(alerts[0]["type"], "arp_spoof")
        self.assertEqual(alerts[0]["severity"], "critical")
        self.assertEqual(alerts[0]["src_ip"], ATK)

    def test_rogue_dhcp(self):
        d = make()
        offer = (
            Ether(src=ATK_MAC)
            / IP(src=ATK, dst="255.255.255.255")
            / UDP(sport=67, dport=68)
            / BOOTP(op=2)
            / DHCP(options=[("message-type", "offer"), ("server_id", ATK), "end"])
        )
        feed(d, offer)
        self.assertIn("rogue_dhcp", [a["type"] for a in d.collect()[2]])

    def test_port_scan_below_threshold_is_not_a_scan(self):
        d = make()
        for port in range(1, d.cfg.portscan_ports):
            feed(d, Ether(src=ATK_MAC) / IP(src=ATK, dst=VICTIM) / TCP(dport=port, flags="S"))
        self.assertEqual(types(d), [])

    def test_trusted_mac_is_excluded_from_scan_and_flood_alerts(self):
        d = make()
        d.set_trusted([ATK_MAC])
        for port in range(1, 40):
            feed(d, Ether(src=ATK_MAC) / IP(src=ATK, dst=VICTIM) / TCP(dport=port, flags="S"))
        for _ in range(120):
            feed(d, Ether(src=ATK_MAC) / IP(src=ATK, dst=VICTIM) / ICMP(type=8))
        self.assertEqual(types(d), [])

    def test_icmp_below_threshold_is_not_a_flood(self):
        d = make()
        for _ in range(d.cfg.icmp_rate - 1):
            feed(d, Ether(src=ATK_MAC) / IP(src=ATK, dst=VICTIM) / ICMP(type=8))
        self.assertEqual(types(d), [])

    def test_trusted_mac_claiming_multiple_ips_is_not_spoof(self):
        d = make()
        d.set_trusted([ATK_MAC])
        for idx in range(91, 94):
            feed(d, Ether(src=ATK_MAC) / ARP(op=2, psrc=f"192.168.1.{idx}", hwsrc=ATK_MAC, pdst=VICTIM))
        self.assertEqual(d.collect()[2], [])

    def test_rogue_dhcp_ack(self):
        d = make()
        ack = (
            Ether(src=ATK_MAC)
            / IP(src=ATK, dst="255.255.255.255")
            / UDP(sport=67, dport=68)
            / BOOTP(op=2)
            / DHCP(options=[("message-type", "ack"), ("server_id", ATK), "end"])
        )
        feed(d, ack)
        self.assertIn("rogue_dhcp", [a["type"] for a in d.collect()[2]])

    def test_real_gateway_dhcp_is_fine(self):
        d = make()
        offer = (
            Ether(src=GW_MAC, dst="ff:ff:ff:ff:ff:ff")
            / IP(src=GW)
            / UDP(sport=67, dport=68)
            / BOOTP(op=2)
            / DHCP(options=[("message-type", "offer"), ("server_id", GW), "end"])
        )
        feed(d, offer)
        self.assertEqual(d.collect()[2], [])

    def test_own_port_scan_is_not_a_flood(self):
        d = make()
        for i in range(300):
            feed(d, Ether() / IP(src="192.168.1.10", dst=VICTIM) / TCP(sport=1000 + i, dport=i + 1, flags="S"))
        self.assertEqual(types(d), [])

    def test_placeholder_mac_is_not_spoofing(self):
        d = make()
        d.learn({"192.168.1.30": "00:00:00:00:00:00"})
        feed(d, Ether(src="dd:dd:dd:dd:dd:30") / ARP(op=2, psrc="192.168.1.30", hwsrc="dd:dd:dd:dd:dd:30", pdst=GW))
        self.assertEqual(d.collect()[2], [])

    def test_traffic_accounting(self):
        d = make()
        feed(d, Ether() / IP(src=VICTIM, dst="8.8.8.8") / UDP(sport=5000, dport=53) / (b"x" * 100))
        devs, proto, _ = d.collect()
        self.assertEqual(proto["dns"], 1)
        self.assertEqual(devs[0]["ip"], VICTIM)
        self.assertGreater(devs[0]["bytes_out"], 100)


if __name__ == "__main__":
    unittest.main()
