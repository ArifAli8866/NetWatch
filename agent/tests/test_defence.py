"""Firewall blocking on Linux (iptables) and Windows (netsh), with every command mocked.

Nothing here touches the real firewall, so it runs on any OS without root:
    python3 -m unittest discover -s tests -v
"""

import os
import subprocess
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from netwatch import defence  # noqa: E402
from netwatch import platform as plat  # noqa: E402

IP = "192.168.1.66"
MAC = "BB:BB:BB:BB:BB:66"


class FakeShell:
    """Records commands and answers them like the real tools would."""

    def __init__(self, existing_rules: int = 0, show_all: str = ""):
        self.calls: list[list[str]] = []
        self.existing = existing_rules  # Windows rules that already exist (0, 1 or 2)
        self.show_all = show_all

    def __call__(self, cmd: list[str]) -> subprocess.CompletedProcess:
        self.calls.append(cmd)
        rc, out = 0, ""
        if cmd[:4] == ["netsh", "advfirewall", "firewall", "show"]:
            if "name=all" in cmd:
                out = self.show_all
            else:  # existence check for one direction
                rc = 0 if self.existing > 0 else 1
                self.existing = max(0, self.existing - 1)
        elif cmd[:4] == ["netsh", "advfirewall", "firewall", "delete"]:
            out = "\nDeleted 2 rule(s).\nOk.\n"
        elif cmd[:2] == ["iptables", "-C"] or cmd[:3] == ["iptables", "-n", "-L"]:
            rc = 1  # chain / rule does not exist yet
        elif cmd[:2] == ["iptables", "-D"]:
            rc = 1  # nothing left to delete
        return subprocess.CompletedProcess(cmd, rc, out, "")


def on(os_name: str, admin: bool = True):
    """Patch the agent to behave as if it runs on `os_name` ("linux" or "windows")."""
    return [
        mock.patch.object(plat, "IS_WINDOWS", os_name == "windows"),
        mock.patch.object(plat, "IS_LINUX", os_name == "linux"),
        mock.patch.object(plat, "IS_MAC", os_name == "mac"),
        mock.patch.object(plat, "is_admin", return_value=admin),
    ]


class Patched(unittest.TestCase):
    def use(self, os_name: str, shell: FakeShell, admin: bool = True):
        for p in [*on(os_name, admin), mock.patch.object(defence, "_run", shell)]:
            p.start()
            self.addCleanup(p.stop)


class WindowsTests(Patched):
    def test_block_adds_inbound_and_outbound_rules(self):
        sh = FakeShell()
        self.use("windows", sh)
        res = defence.block(IP)
        adds = [c for c in sh.calls if c[3] == "add"]
        self.assertEqual(len(adds), 2)
        for cmd, direction in zip(adds, ("in", "out")):
            self.assertEqual(cmd[:5], ["netsh", "advfirewall", "firewall", "add", "rule"])
            self.assertIn(f"name=NetWatch block {IP}", cmd)
            self.assertIn(f"dir={direction}", cmd)
            self.assertIn("action=block", cmd)
            self.assertIn(f"remoteip={IP}", cmd)
        self.assertEqual(res["rules_added"], 2)

    def test_block_is_idempotent(self):
        sh = FakeShell(existing_rules=2)
        self.use("windows", sh)
        res = defence.block(IP)
        self.assertFalse([c for c in sh.calls if c[3] == "add"])
        self.assertEqual(res["rules_added"], 0)

    def test_block_with_mac_explains_ip_only(self):
        sh = FakeShell()
        self.use("windows", sh)
        res = defence.block(IP, MAC)
        self.assertIn("blocked by IP", res["message"])
        self.assertFalse(any("mac" in " ".join(c).lower() for c in sh.calls))

    def test_unblock_deletes_rules_by_name(self):
        sh = FakeShell()
        self.use("windows", sh)
        res = defence.unblock(IP)
        self.assertEqual(sh.calls, [["netsh", "advfirewall", "firewall", "delete", "rule", f"name=NetWatch block {IP}"]])
        self.assertEqual(res["rules_removed"], 2)

    def test_blocked_ips_parses_netsh_output(self):
        listing = (
            "Rule Name:                            NetWatch block 192.168.1.66\n"
            "Direction:                            In\n\n"
            "Rule Name:                            NetWatch block 192.168.1.66\n"
            "Direction:                            Out\n\n"
            "Rule Name:                            NetWatch block 10.0.0.9\n\n"
            "Rule Name:                            Some other app\n"
        )
        self.use("windows", FakeShell(show_all=listing))
        self.assertEqual(defence.blocked_ips(), ["10.0.0.9", "192.168.1.66"])

    def test_needs_administrator(self):
        self.use("windows", FakeShell(), admin=False)
        with self.assertRaisesRegex(PermissionError, "Administrator"):
            defence.block(IP)

    def test_arp_protection_is_linux_only(self):
        self.use("windows", FakeShell())
        with self.assertRaises(NotImplementedError):
            defence.arp_protect("192.168.1.1", "Wi-Fi", "aa:aa:aa:aa:aa:01")


class LinuxTests(Patched):
    def test_block_uses_iptables_chain_with_mac_rule(self):
        sh = FakeShell()
        self.use("linux", sh)
        defence.block(IP, MAC)
        appends = [c for c in sh.calls if c[:2] == ["iptables", "-A"]]
        self.assertIn(["iptables", "-A", "NETWATCH", "-s", IP, "-j", "DROP"], appends)
        self.assertIn(["iptables", "-A", "NETWATCH", "-m", "mac", "--mac-source", MAC.lower(), "-j", "DROP"], appends)
        self.assertFalse(any(c[0] == "netsh" for c in sh.calls))

    def test_needs_root(self):
        self.use("linux", FakeShell(), admin=False)
        with self.assertRaisesRegex(PermissionError, "root"):
            defence.block(IP)


class CommonTests(Patched):
    def test_rejects_invalid_ip(self):
        for os_name in ("linux", "windows"):
            sh = FakeShell()
            self.use(os_name, sh)
            with self.assertRaises(ValueError):
                defence.block("1.2.3.4; rm -rf /")
            self.assertEqual(sh.calls, [])

    def test_macos_explains_unsupported(self):
        self.use("mac", FakeShell())
        with self.assertRaises(NotImplementedError):
            defence.block(IP)


if __name__ == "__main__":
    unittest.main()
