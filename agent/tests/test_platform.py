"""platform.arp_table(): parsing the OS ARP/neighbour table on Linux, macOS and Windows.

The command output is canned (real samples from each OS), so this runs anywhere without root:
    python3 -m unittest discover -s tests -v
"""

import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from netwatch import platform as plat  # noqa: E402

LINUX_IP_NEIGH = """\
192.168.1.1 dev wlp2s0 lladdr 11:22:33:44:55:66 REACHABLE
192.168.1.20 dev wlp2s0 lladdr aa:bb:cc:dd:ee:20 STALE
192.168.1.21 dev wlp2s0 lladdr aa:bb:cc:dd:ee:21 DELAY
192.168.1.30 dev wlp2s0  FAILED
192.168.1.31 dev wlp2s0  INCOMPLETE
192.168.1.32 dev wlp2s0 lladdr aa:bb:cc:dd:ee:32 FAILED
192.168.1.33 dev wlp2s0 lladdr aa:bb:cc:dd:ee:33 INCOMPLETE
"""

MAC_ARP_AN = """\
? (192.168.1.1) at 11:22:33:44:55:66 on en0 ifscope [ethernet]
? (192.168.1.20) at 0:bb:c:d:ee:20 on en0 ifscope [ethernet]
? (192.168.1.30) at (incomplete) on en0 ifscope [ethernet]
? (224.0.0.251) at 1:0:5e:0:0:fb on en0 ifscope permanent [ethernet]
"""

WINDOWS_ARP_A = """\

Interface: 192.168.1.10 --- 0xb
  Internet Address      Physical Address      Type
  192.168.1.1           11-22-33-44-55-66     dynamic
  192.168.1.20          AA-BB-CC-DD-EE-20     dynamic
  192.168.1.255         ff-ff-ff-ff-ff-ff     static
  224.0.0.22            01-00-5e-00-00-16     static
"""


def arp_table_on(os_name: str, output: str) -> tuple[dict[str, str], list]:
    """Run plat.arp_table() as if on os_name, with `output` as the command's output."""
    with mock.patch.object(plat, "IS_WINDOWS", os_name == "windows"), \
            mock.patch.object(plat, "IS_MAC", os_name == "mac"), \
            mock.patch.object(plat, "run", return_value=output) as run:
        return plat.arp_table(), run.call_args_list


class LinuxArpTableTest(unittest.TestCase):
    def test_parses_ip_neigh_and_skips_failed_and_incomplete(self):
        table, calls = arp_table_on("linux", LINUX_IP_NEIGH)
        self.assertEqual(calls[0].args[0], ["ip", "-4", "neigh", "show"])
        self.assertEqual(table, {
            "192.168.1.1": "11:22:33:44:55:66",
            "192.168.1.20": "aa:bb:cc:dd:ee:20",
            "192.168.1.21": "aa:bb:cc:dd:ee:21",
        })

    def test_empty_output(self):
        self.assertEqual(arp_table_on("linux", "")[0], {})


class MacArpTableTest(unittest.TestCase):
    def test_pads_short_hex_and_skips_incomplete(self):
        table, calls = arp_table_on("mac", MAC_ARP_AN)
        self.assertEqual(calls[0].args[0], ["arp", "-an"])
        self.assertEqual(table["192.168.1.1"], "11:22:33:44:55:66")
        self.assertEqual(table["192.168.1.20"], "00:bb:0c:0d:ee:20")  # '0:bb:c:d' padded
        self.assertNotIn("192.168.1.30", table)  # (incomplete)

    def test_pad_mac_helper(self):
        self.assertEqual(plat._pad_mac("0:1:2:a:B:cc"), "00:01:02:0a:0b:cc")
        self.assertEqual(plat._pad_mac("not:a:mac"), "not:a:mac")  # left alone if not 6 parts


class WindowsArpTableTest(unittest.TestCase):
    def test_converts_dashes_and_lowercases(self):
        table, calls = arp_table_on("windows", WINDOWS_ARP_A)
        self.assertEqual(calls[0].args[0], ["arp", "-a"])
        self.assertEqual(table["192.168.1.1"], "11:22:33:44:55:66")
        self.assertEqual(table["192.168.1.20"], "aa:bb:cc:dd:ee:20")

    def test_header_lines_are_ignored(self):
        table, _ = arp_table_on("windows", WINDOWS_ARP_A)
        self.assertNotIn("192.168.1.10", table)  # the "Interface:" line is not a neighbour
        # static broadcast/multicast entries are reported as-is; discovery.normalise_mac and
        # the subnet filter in discovery.discover() drop them later
        self.assertEqual(table["192.168.1.255"], "ff:ff:ff:ff:ff:ff")


if __name__ == "__main__":
    unittest.main()
