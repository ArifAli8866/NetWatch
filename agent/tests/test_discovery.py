"""Device discovery and hostname lookup (reverse DNS, mDNS, NetBIOS).

No root and no real network needed: sweeps are mocked, and mDNS/NetBIOS replies come
from small fake UDP servers on 127.0.0.1 that use a random free port.
    python3 -m unittest discover -s tests -v
"""

import ipaddress
import os
import socket
import struct
import sys
import threading
import time
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from netwatch import discovery, netinfo  # noqa: E402

NET = ipaddress.ip_network("192.168.1.0/24")
OWN_IP, OWN_MAC = "192.168.1.10", "aa:aa:aa:aa:aa:10"
ROUTER = {"192.168.1.1": "11:22:33:44:55:66"}
LOCAL = "127.0.0.1"


def fresh(table: dict[str, str], state: str = "REACHABLE") -> dict[str, tuple[str, str]]:
    """ip -> mac as arp_states() output, every entry in the same neighbour state."""
    return {ip: (mac, state) for ip, mac in table.items()}


# --------------------------------------------------------------------------- fake responders
class FakeUdpServer:
    """Answers every UDP packet on 127.0.0.1:<random port> using reply_fn(request) -> bytes | None."""

    def __init__(self, reply_fn):
        self.reply_fn = reply_fn
        self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.sock.bind((LOCAL, 0))
        self.sock.settimeout(0.1)
        self.port = self.sock.getsockname()[1]
        self.requests: list[bytes] = []
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._serve, daemon=True)

    def _serve(self):
        while not self._stop.is_set():
            try:
                data, addr = self.sock.recvfrom(4096)
            except OSError:
                continue
            self.requests.append(data)
            reply = self.reply_fn(data)
            if reply is not None:
                self.sock.sendto(reply, addr)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        self._thread.join(1)
        self.sock.close()


def labels(name: str) -> bytes:
    return b"".join(bytes([len(p)]) + p.encode() for p in name.split(".")) + b"\x00"


def mdns_reply(request: bytes, hostname: str = "Farhans-iPhone.local", compress: bool = False) -> bytes:
    """Build an mDNS response with the question echoed and one PTR answer."""
    txid = request[:2]
    question = request[12:]  # qname + type + class, as sent
    header = txid + struct.pack("!HHHHH", 0x8400, 1, 1, 0, 0)
    if compress:
        # Real responders shorten names with 0xC0 pointers ("the rest is at offset N"):
        # - the answer's owner name is just a pointer to the question name at offset 12;
        # - the PTR data is "<host>" + a pointer to a "local" label stored right after it.
        owner = b"\xc0\x0c"
        host = hostname.split(".")[0].encode()
        rdata_start = len(header) + len(question) + len(owner) + 10  # 10 = type, class, ttl, rdlength
        local_at = rdata_start + 1 + len(host) + 2  # after the host label and the 2-byte pointer
        rdata = bytes([len(host)]) + host + bytes([0xC0, local_at]) + b"\x05local\x00"
        answer = owner + struct.pack("!HHIH", 12, 1, 120, len(rdata)) + rdata
        return header + question + answer
    rdata = labels(hostname)
    answer = labels(".".join(reversed(LOCAL.split("."))) + ".in-addr.arpa")
    answer += struct.pack("!HHIH", 12, 1, 120, len(rdata)) + rdata
    return header + question + answer


def netbios_reply(request: bytes, names: list[tuple[str, int, int]]) -> bytes:
    """Build a Node Status response. names: (name, suffix, flags)."""
    txid = request[:2]
    header = txid + struct.pack("!HHHHH", 0x8400, 0, 1, 0, 0)
    body = bytes([len(names)])
    for name, suffix, flags in names:
        body += name.encode().ljust(15, b" ")[:15] + bytes([suffix]) + struct.pack("!H", flags)
    body += b"\x00" * 6  # unit ID (MAC) — part of the statistics block
    answer = b"\x20CK" + b"A" * 30 + b"\x00" + struct.pack("!HHIH", 0x21, 1, 0, len(body)) + body
    return header + answer


# --------------------------------------------------------------------------- discover()
class DiscoverTest(unittest.TestCase):
    def setUp(self):
        # never send real packets or wait in tests
        for target, name in ((discovery, "_udp_nudge"), (discovery.time, "sleep"),
                             (discovery, "tcp_liveness_probe")):
            p = mock.patch.object(target, name)
            self.addCleanup(p.stop)
            setattr(self, name.strip("_"), p.start())
        self.tcp_liveness_probe.return_value = set()

    def test_root_uses_arp_sweep_and_adds_own_device(self):
        with mock.patch.object(netinfo, "is_root", return_value=True), \
                mock.patch.object(discovery, "arp_sweep", return_value={"192.168.1.1": "11:22:33:44:55:66"}) as arp, \
                mock.patch.object(discovery, "ping_sweep") as ping:
            found = discovery.discover(NET, "eth0", OWN_IP, OWN_MAC)
        arp.assert_called_once_with(NET, "eth0")
        ping.assert_not_called()
        self.assertEqual(found, {"192.168.1.1": "11:22:33:44:55:66", OWN_IP: OWN_MAC})

    def test_arp_sweep_error_falls_back_to_ping_and_arp_states(self):
        table = {"192.168.1.1": "11:22:33:44:55:66", "192.168.1.20": "aa:bb:cc:dd:ee:20"}
        with mock.patch.object(netinfo, "is_root", return_value=True), \
                mock.patch.object(discovery, "arp_sweep", side_effect=OSError("no permission")), \
                mock.patch.object(discovery, "ping_sweep", return_value=set(table)), \
                mock.patch.object(discovery.plat, "arp_states", return_value=fresh(table)), \
                self.assertLogs("netwatch.discovery", "WARNING") as logs:
            found = discovery.discover(NET, "eth0", OWN_IP, OWN_MAC)
        self.assertIn("falling back to ping sweep", logs.output[0])
        self.assertEqual(found, {"192.168.1.1": "11:22:33:44:55:66", "192.168.1.20": "aa:bb:cc:dd:ee:20",
                                 OWN_IP: OWN_MAC})

    def test_unprivileged_skips_arp_sweep(self):
        with mock.patch.object(netinfo, "is_root", return_value=False), \
                mock.patch.object(discovery, "arp_sweep") as arp, \
                mock.patch.object(discovery, "ping_sweep", return_value={"192.168.1.1"}), \
                mock.patch.object(discovery.plat, "arp_states", return_value=fresh(ROUTER)):
            found = discovery.discover(NET, "eth0", None, None)
        arp.assert_not_called()
        self.assertEqual(found, {"192.168.1.1": "11:22:33:44:55:66"})

    def test_ping_alive_but_not_in_arp_states_is_skipped(self):
        with mock.patch.object(netinfo, "is_root", return_value=False), \
                mock.patch.object(discovery, "ping_sweep", return_value={"192.168.1.1", "192.168.1.30"}), \
                mock.patch.object(discovery.plat, "arp_states", return_value=fresh(ROUTER)):
            found = discovery.discover(NET, "eth0", None, None)
        self.assertEqual(found, {"192.168.1.1": "11:22:33:44:55:66"})

    def test_filters_placeholder_and_invalid_macs_and_lowercases(self):
        table = {
            "192.168.1.1": "11:22:33:AA:BB:CC",  # uppercase -> lowercased
            "192.168.1.2": "00:00:00:00:00:00",  # incomplete entry
            "192.168.1.3": "not-a-mac",
            "192.168.1.4": "AA-BB-CC-DD-EE-04",  # Windows style
            "192.168.1.5": "ff:ff:ff:ff:ff:ff",
        }
        with mock.patch.object(netinfo, "is_root", return_value=False), \
                mock.patch.object(discovery, "ping_sweep", return_value=set(table)), \
                mock.patch.object(discovery.plat, "arp_states", return_value=fresh(table)):
            found = discovery.discover(NET, "eth0", OWN_IP, "AA-AA-AA-AA-AA-10")
        self.assertEqual(found, {"192.168.1.1": "11:22:33:aa:bb:cc", "192.168.1.4": "aa:bb:cc:dd:ee:04",
                                 OWN_IP: OWN_MAC})

    def test_arp_sweep_results_are_normalised_too(self):
        swept = {"192.168.1.1": "11:22:33:AA:BB:CC", "192.168.1.2": "00:00:00:00:00:00"}
        with mock.patch.object(netinfo, "is_root", return_value=True), \
                mock.patch.object(discovery, "arp_sweep", return_value=swept):
            found = discovery.discover(NET, "eth0", None, None)
        self.assertEqual(found, {"192.168.1.1": "11:22:33:aa:bb:cc"})


class ResolveHostnamesTest(unittest.TestCase):
    def test_resolves_many_ips(self):
        names = {"192.168.1.1": "router", "192.168.1.20": "laptop", "192.168.1.30": None}
        with mock.patch.object(netinfo, "hostname_for", side_effect=names.get):
            self.assertEqual(discovery.resolve_hostnames(list(names)), names)

    def test_empty_list(self):
        self.assertEqual(discovery.resolve_hostnames([]), {})


# --------------------------------------------------------------------------- mDNS
class MdnsTest(unittest.TestCase):
    def test_valid_local_ptr_reply(self):
        with FakeUdpServer(mdns_reply) as srv:
            name = netinfo._mdns_name(LOCAL, timeout=1.0, port=srv.port)
        self.assertEqual(name, "Farhans-iPhone")
        # the query asked for the reversed IP as a PTR record
        self.assertIn(labels("1.0.0.127.in-addr.arpa"), srv.requests[0])
        self.assertEqual(srv.requests[0][-4:], struct.pack("!HH", 12, 1))

    def test_compressed_labels(self):
        with FakeUdpServer(lambda req: mdns_reply(req, "printer-hp.local", compress=True)) as srv:
            name = netinfo._mdns_name(LOCAL, timeout=1.0, port=srv.port)
        self.assertEqual(name, "printer-hp")

    def test_wrong_transaction_id_is_ignored(self):
        def wrong_id(req):
            reply = mdns_reply(req)
            other = (int.from_bytes(req[:2], "big") ^ 1).to_bytes(2, "big")  # not our query's ID
            return other + reply[2:]
        with FakeUdpServer(wrong_id) as srv:
            self.assertIsNone(netinfo._mdns_name(LOCAL, timeout=0.5, port=srv.port))

    def test_malformed_reply(self):
        too_short = lambda _req: b"\x00"  # noqa: E731
        # says "1 answer" but the answer name is a pointer past the end of the packet
        bad_pointer = lambda req: req[:2] + struct.pack("!HHHHH", 0x8400, 0, 1, 0, 0) + b"\xc0\xff"  # noqa: E731
        for reply_fn in (too_short, bad_pointer):
            with FakeUdpServer(reply_fn) as srv:
                self.assertIsNone(netinfo._mdns_name(LOCAL, timeout=0.5, port=srv.port))

    def test_pointer_loop_does_not_hang(self):
        # answer name is a pointer to itself
        def loop(req):
            hdr = req[:2] + struct.pack("!HHHHH", 0x8400, 0, 1, 0, 0)
            return hdr + b"\xc0\x0c" + struct.pack("!HHIH", 12, 1, 1, 2) + b"\xc0\x0c"
        with FakeUdpServer(loop) as srv:
            self.assertIsNone(netinfo._mdns_name(LOCAL, timeout=0.5, port=srv.port))

    def test_timeout_when_nobody_answers(self):
        with FakeUdpServer(lambda _r: None) as srv:
            self.assertIsNone(netinfo._mdns_name(LOCAL, timeout=0.2, port=srv.port))

    def test_rejects_non_ipv4(self):
        self.assertIsNone(netinfo._mdns_name("not-an-ip"))
        self.assertIsNone(netinfo._mdns_name("::1"))

    def test_hostname_is_sanitised(self):
        with FakeUdpServer(lambda req: mdns_reply(req, "bad\x07name.local")) as srv:
            self.assertEqual(netinfo._mdns_name(LOCAL, timeout=1.0, port=srv.port), "badname")
        long = "a" * 60 + "." + "b" * 60 + "." + "c" * 60 + ".local"
        with FakeUdpServer(lambda req: mdns_reply(req, long)) as srv:
            self.assertEqual(len(netinfo._mdns_name(LOCAL, timeout=1.0, port=srv.port)), 128)


# --------------------------------------------------------------------------- NetBIOS
class NetbiosTest(unittest.TestCase):
    def test_workstation_name(self):
        names = [("WORKGROUP", 0x00, 0x8400), ("FARHAN-PC", 0x00, 0x0400), ("FARHAN-PC", 0x20, 0x0400)]
        with FakeUdpServer(lambda req: netbios_reply(req, names)) as srv:
            name = netinfo._netbios_name(LOCAL, timeout=1.0, port=srv.port)
        self.assertEqual(name, "FARHAN-PC")
        req = srv.requests[0]
        self.assertEqual(req[12:46], b"\x20CK" + b"A" * 30 + b"\x00")  # NBSTAT "*"
        self.assertEqual(req[46:50], struct.pack("!HH", 0x21, 1))

    def test_group_names_only(self):
        names = [("WORKGROUP", 0x00, 0x8400), ("WORKGROUP", 0x1E, 0x8400)]
        with FakeUdpServer(lambda req: netbios_reply(req, names)) as srv:
            self.assertIsNone(netinfo._netbios_name(LOCAL, timeout=1.0, port=srv.port))

    def test_timeout(self):
        with FakeUdpServer(lambda _r: None) as srv:
            self.assertIsNone(netinfo._netbios_name(LOCAL, timeout=0.2, port=srv.port))

    def test_truncated_reply(self):
        names = [("FARHAN-PC", 0x00, 0x0400)]
        with FakeUdpServer(lambda req: netbios_reply(req, names)[:60]) as srv:
            self.assertIsNone(netinfo._netbios_name(LOCAL, timeout=0.5, port=srv.port))


# --------------------------------------------------------------------------- hostname_for() and OUI
class HostnameForTest(unittest.TestCase):
    def setUp(self):
        netinfo._host_cache.clear()

    def tearDown(self):
        netinfo._host_cache.clear()

    def _patch(self, rdns=None, mdns=None, nb=None):
        def gethostbyaddr(ip):
            if rdns is None:
                raise socket.herror("not found")
            return (rdns, [], [ip])
        return (mock.patch.object(netinfo.socket, "gethostbyaddr", side_effect=gethostbyaddr),
                mock.patch.object(netinfo, "_mdns_name", return_value=mdns),
                mock.patch.object(netinfo, "_netbios_name", return_value=nb))

    def test_reverse_dns_first(self):
        p1, p2, p3 = self._patch(rdns="router.lan", mdns="x", nb="y")
        with p1, p2 as m, p3 as n:
            self.assertEqual(netinfo.hostname_for("192.168.1.1"), "router.lan")
        m.assert_not_called()
        n.assert_not_called()

    def test_mdns_when_no_reverse_dns(self):
        p1, p2, p3 = self._patch(mdns="Farhans-iPhone", nb="y")
        with p1, p2, p3 as n:
            self.assertEqual(netinfo.hostname_for("192.168.1.20"), "Farhans-iPhone")
        n.assert_not_called()

    def test_netbios_last(self):
        p1, p2, p3 = self._patch(nb="FARHAN-PC")
        with p1, p2, p3:
            self.assertEqual(netinfo.hostname_for("192.168.1.21"), "FARHAN-PC")

    def test_reverse_dns_returning_the_ip_counts_as_no_name(self):
        p1, p2, p3 = self._patch(rdns="192.168.1.22", mdns="phone")
        with p1, p2, p3:
            self.assertEqual(netinfo.hostname_for("192.168.1.22"), "phone")

    def test_found_name_is_cached(self):
        p1, p2, p3 = self._patch(mdns="phone")
        with p1 as g, p2 as m, p3:
            netinfo.hostname_for("192.168.1.23")
            self.assertEqual(netinfo.hostname_for("192.168.1.23"), "phone")
        self.assertEqual(g.call_count, 1)
        self.assertEqual(m.call_count, 1)

    def test_no_name_is_not_cached(self):
        p1, p2, p3 = self._patch()
        with p1 as g, p2, p3:
            self.assertIsNone(netinfo.hostname_for("192.168.1.24"))
            self.assertIsNone(netinfo.hostname_for("192.168.1.24"))
        self.assertEqual(g.call_count, 2)  # tried again next time
        self.assertNotIn("192.168.1.24", netinfo._host_cache)


class OuiFallbackTest(unittest.TestCase):
    def setUp(self):
        netinfo._oui_db.cache_clear()

    def tearDown(self):
        netinfo._oui_db.cache_clear()

    def test_fallback_when_nmap_db_missing(self):
        with mock.patch.object(netinfo.os.path, "exists", return_value=False):
            self.assertEqual(netinfo.vendor_for("3c:07:54:12:34:56"), "Apple")
            self.assertEqual(netinfo.vendor_for("24:0A:C4:00:00:01"), "Espressif")
            self.assertEqual(netinfo.vendor_for("50-c7-bf-00-00-01"), "TP-Link Technologies")
            self.assertEqual(netinfo.vendor_for("00:e0:4c:00:00:01"), "Realtek Semiconductor")
            self.assertEqual(netinfo.vendor_for("b8:27:eb:00:00:01"), "Raspberry Pi Foundation")
            self.assertIsNone(netinfo.vendor_for("00:11:00:00:00:01"))  # unknown prefix

    def test_fallback_covers_requested_vendors(self):
        vendors = set(netinfo._FALLBACK_OUIS.values())
        for want in ("Apple", "Samsung", "Intel", "Google", "TP-Link", "ASUS", "Espressif", "Realtek", "Dell"):
            self.assertTrue(any(want.lower() in v.lower() for v in vendors), want)

    def test_randomised_mac(self):
        self.assertEqual(netinfo.vendor_for("da:a1:19:00:00:01"), "Private (randomised MAC)")


# --------------------------------------------------------------------------- Task 9
class ScanNetworkTest(unittest.TestCase):
    def test_small_networks_unchanged(self):
        for cidr in ("192.168.1.0/24", "10.0.0.0/22", "192.168.1.128/25"):
            net = ipaddress.ip_network(cidr)
            self.assertEqual(discovery.scan_network(net, "192.168.1.10"), net)

    def test_slash16_narrowed_around_own_ip(self):
        net = ipaddress.ip_network("172.16.0.0/16")
        self.assertEqual(discovery.scan_network(net, "172.16.37.200"), ipaddress.ip_network("172.16.36.0/22"))

    def test_slash20_narrowed_around_own_ip(self):
        net = ipaddress.ip_network("10.10.0.0/20")
        self.assertEqual(discovery.scan_network(net, "10.10.9.5"), ipaddress.ip_network("10.10.8.0/22"))

    def test_own_ip_missing_or_outside_uses_first_slash22(self):
        net = ipaddress.ip_network("10.10.0.0/20")
        first = ipaddress.ip_network("10.10.0.0/22")
        for own in (None, "192.168.1.10", "not-an-ip"):
            self.assertEqual(discovery.scan_network(net, own), first)

    def test_result_is_never_bigger_than_max_hosts(self):
        net = ipaddress.ip_network("10.0.0.0/8")
        self.assertLessEqual(discovery.scan_network(net, "10.200.3.4").num_addresses - 2, 1024)


class DiscoverLargeNetworkTest(unittest.TestCase):
    def setUp(self):
        for target, name in ((discovery, "_udp_nudge"), (discovery.time, "sleep")):
            p = mock.patch.object(target, name)
            self.addCleanup(p.stop)
            p.start()

    def test_root_sweeps_only_the_narrowed_part(self):
        big = ipaddress.ip_network("172.16.0.0/16")
        with mock.patch.object(netinfo, "is_root", return_value=True), \
                mock.patch.object(discovery, "arp_sweep", return_value={}) as arp:
            discovery.discover(big, "eth0", "172.16.37.200", None)
        arp.assert_called_once_with(ipaddress.ip_network("172.16.36.0/22"), "eth0")

    def test_max_hosts_none_sweeps_everything(self):
        # the agent's --allow-large option
        big = ipaddress.ip_network("172.16.0.0/16")
        with mock.patch.object(netinfo, "is_root", return_value=True), \
                mock.patch.object(discovery, "arp_sweep", return_value={}) as arp:
            discovery.discover(big, "eth0", "172.16.37.200", None, max_hosts=None)
        arp.assert_called_once_with(big, "eth0")


class UnprivilegedArpTest(unittest.TestCase):
    """Without root: UDP nudge + ping, then read the OS ARP table."""

    def setUp(self):
        self.nudge = mock.patch.object(discovery, "_udp_nudge").start()
        self.sleep = mock.patch.object(discovery.time, "sleep").start()
        self.tcp = mock.patch.object(discovery, "tcp_liveness_probe", return_value=set()).start()
        mock.patch.object(netinfo, "is_root", return_value=False).start()
        self.addCleanup(mock.patch.stopall)

    def _discover(self, table, alive=frozenset()):
        with mock.patch.object(discovery, "ping_sweep", return_value=set(alive)), \
                mock.patch.object(discovery.plat, "arp_states", return_value=fresh(table)):
            return discovery.discover(NET, "eth0", None, None)

    def test_finds_icmp_silent_host_from_arp_states(self):
        # 192.168.1.50 drops ping (not in alive) but answered ARP
        found = self._discover({"192.168.1.50": "aa:bb:cc:dd:ee:50"}, alive=set())
        self.assertEqual(found, {"192.168.1.50": "aa:bb:cc:dd:ee:50"})

    def test_nudges_every_host_then_waits(self):
        self._discover({})
        ips = self.nudge.call_args[0][0]
        self.assertEqual(len(ips), 254)
        self.assertEqual((ips[0], ips[-1]), ("192.168.1.1", "192.168.1.254"))
        self.sleep.assert_called_once_with(discovery.ARP_SETTLE)

    def test_ignores_broadcast_network_outside_and_placeholders(self):
        table = {
            "192.168.1.20": "aa:bb:cc:dd:ee:20",  # real device
            "192.168.1.255": "11:22:33:44:55:ff",  # broadcast address of the /24
            "192.168.1.0": "11:22:33:44:55:00",  # network address
            "10.0.0.5": "aa:bb:cc:dd:ee:05",  # other subnet (e.g. VPN or second NIC)
            "192.168.1.30": "00:00:00:00:00:00",  # incomplete entry
            "192.168.1.31": "ff:ff:ff:ff:ff:ff",
            "192.168.1.32": "garbage",
        }
        self.assertEqual(self._discover(table), {"192.168.1.20": "aa:bb:cc:dd:ee:20"})


class UdpNudgeTest(unittest.TestCase):
    def test_sends_one_packet_per_ip_without_waiting(self):
        srv = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        srv.bind((LOCAL, 0))
        srv.settimeout(1.0)
        self.addCleanup(srv.close)
        discovery._udp_nudge([LOCAL, LOCAL, "not-an-ip"], port=srv.getsockname()[1])
        got = [srv.recvfrom(64)[0] for _ in range(2)]  # bad IP was skipped, not raised
        self.assertEqual(got, [b"", b""])


class HostnameCacheHelpersTest(unittest.TestCase):
    def setUp(self):
        netinfo._host_cache.clear()
        self.addCleanup(netinfo._host_cache.clear)

    def test_cached_and_invalidate(self):
        self.assertIsNone(netinfo.cached_hostname("192.168.1.40"))
        netinfo._host_cache["192.168.1.40"] = "old-laptop"
        self.assertEqual(netinfo.cached_hostname("192.168.1.40"), "old-laptop")
        netinfo.invalidate_hostname("192.168.1.40")
        self.assertIsNone(netinfo.cached_hostname("192.168.1.40"))
        netinfo.invalidate_hostname("192.168.1.40")  # forgetting twice is fine


class HostnameRefresherTest(unittest.TestCase):
    IP = "192.168.1.60"

    def setUp(self):
        netinfo._host_cache.clear()
        self.addCleanup(netinfo._host_cache.clear)
        self.now = 1000.0
        self.answers: dict[str, str | None] = {}
        self.calls: list[list[str]] = []

        def fake_resolve(ips):
            self.calls.append(list(ips))
            out = {}
            for ip in ips:
                out[ip] = self.answers.get(ip)
                if out[ip]:
                    netinfo._host_cache[ip] = out[ip]  # like hostname_for() caching it
            return out

        self.r = discovery.HostnameRefresher(retry_after=300, clock=lambda: self.now, resolve=fake_resolve)

    def test_new_ip_looked_up_once(self):
        self.answers[self.IP] = "phone"
        self.assertEqual(self.r.refresh({self.IP: "aa:00:00:00:00:60"}), {self.IP: "phone"})
        self.now += 10
        self.assertEqual(self.r.refresh({self.IP: "aa:00:00:00:00:60"}), {self.IP: "phone"})
        self.assertEqual(self.calls, [[self.IP]])  # no second lookup

    def test_nameless_device_retried_after_cooldown(self):
        mac = "aa:00:00:00:00:60"
        self.assertEqual(self.r.refresh({self.IP: mac}), {self.IP: None})
        self.now += 299
        self.r.refresh({self.IP: mac})
        self.assertEqual(len(self.calls), 1)  # too soon
        self.answers[self.IP] = "phone-woke-up"
        self.now += 1
        self.assertEqual(self.r.refresh({self.IP: mac}), {self.IP: "phone-woke-up"})
        self.assertEqual(len(self.calls), 2)

    def test_mac_change_drops_stale_name_and_looks_up_again(self):
        self.answers[self.IP] = "old-laptop"
        self.r.refresh({self.IP: "aa:00:00:00:00:01"})
        # DHCP gives the same IP to a different device
        self.answers[self.IP] = "new-phone"
        self.now += 5
        self.assertEqual(self.r.refresh({self.IP: "bb:00:00:00:00:02"}), {self.IP: "new-phone"})
        self.assertEqual(self.calls, [[self.IP], [self.IP]])

    def test_mac_change_to_nameless_device_shows_no_old_name(self):
        self.answers[self.IP] = "old-laptop"
        self.r.refresh({self.IP: "aa:00:00:00:00:01"})
        self.answers[self.IP] = None
        self.assertEqual(self.r.refresh({self.IP: "bb:00:00:00:00:02"}), {self.IP: None})
        self.assertIsNone(netinfo.cached_hostname(self.IP))

    def test_nothing_due_means_no_lookup(self):
        self.r.refresh({})
        self.assertEqual(self.calls, [])



# --------------------------------------------------------------------------- Task 10: stale-ARP ghosts
def free_closed_port() -> int:
    """A localhost port that nothing listens on (connecting to it gets RST / ECONNREFUSED)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind((LOCAL, 0))
    port = s.getsockname()[1]
    s.close()
    return port


class TcpLivenessProbeTest(unittest.TestCase):
    def test_listening_port_is_live(self):
        srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv.bind((LOCAL, 0))
        srv.listen()
        self.addCleanup(srv.close)
        self.assertEqual(discovery.tcp_liveness_probe([LOCAL], ports=(srv.getsockname()[1],)), {LOCAL})

    def test_closed_port_refused_still_proves_live(self):
        # RST from a closed port = the host is there
        self.assertEqual(discovery.tcp_liveness_probe([LOCAL], ports=(free_closed_port(),)), {LOCAL})

    def test_unreachable_host_is_not_live(self):
        # 192.0.2.0/24 is reserved for documentation (RFC 5737): nothing ever answers there
        start = time.monotonic()
        self.assertEqual(discovery.tcp_liveness_probe(["192.0.2.123"], ports=(80, 443), timeout=0.3), set())
        self.assertLess(time.monotonic() - start, 2.0)  # all ports tried at once, not one by one

    def test_mixed_list_and_empty(self):
        got = discovery.tcp_liveness_probe([LOCAL, "192.0.2.124"], ports=(free_closed_port(),), timeout=0.3)
        self.assertEqual(got, {LOCAL})
        self.assertEqual(discovery.tcp_liveness_probe([]), set())


class GhostFilterTest(unittest.TestCase):
    """Non-root discover(): trust fresh ARP entries, TCP-check the rest, drop ghosts."""

    def setUp(self):
        mock.patch.object(discovery, "_udp_nudge").start()
        mock.patch.object(discovery.time, "sleep").start()
        mock.patch.object(netinfo, "is_root", return_value=False).start()
        self.addCleanup(mock.patch.stopall)

    def _discover(self, states, alive=(), tcp_ok=(), states_after=None):
        """states: ip -> (mac, state). states_after: table re-read after the TCP probes."""
        reads = [states, states_after if states_after is not None else states]
        with mock.patch.object(discovery, "ping_sweep", return_value=set(alive)), \
                mock.patch.object(discovery.plat, "arp_states", side_effect=reads), \
                mock.patch.object(discovery, "tcp_liveness_probe", return_value=set(tcp_ok)) as tcp:
            return discovery.discover(NET, "eth0", None, None), tcp

    def test_reachable_host_kept_without_tcp_probe(self):
        found, tcp = self._discover({"192.168.1.20": ("aa:bb:cc:dd:ee:20", "REACHABLE")})
        self.assertEqual(found, {"192.168.1.20": "aa:bb:cc:dd:ee:20"})
        tcp.assert_not_called()

    def test_stale_host_answering_tcp_is_kept(self):
        found, tcp = self._discover({"192.168.1.21": ("aa:bb:cc:dd:ee:21", "STALE")}, tcp_ok={"192.168.1.21"})
        self.assertEqual(found, {"192.168.1.21": "aa:bb:cc:dd:ee:21"})
        tcp.assert_called_once_with(["192.168.1.21"])

    def test_unreachable_stale_host_is_dropped_as_ghost(self):
        found, _ = self._discover({"192.168.1.22": ("aa:bb:cc:dd:ee:22", "STALE")}, tcp_ok=set())
        self.assertEqual(found, {})

    def test_delay_and_probe_are_checked_too(self):
        # the UDP nudge itself moves a STALE ghost to DELAY, so DELAY alone proves nothing
        states = {"192.168.1.23": ("aa:bb:cc:dd:ee:23", "DELAY"), "192.168.1.24": ("aa:bb:cc:dd:ee:24", "PROBE")}
        found, tcp = self._discover(states, tcp_ok={"192.168.1.24"})
        self.assertEqual(found, {"192.168.1.24": "aa:bb:cc:dd:ee:24"})
        self.assertEqual(sorted(tcp.call_args[0][0]), ["192.168.1.23", "192.168.1.24"])

    def test_ping_reply_is_trusted_whatever_the_state(self):
        found, tcp = self._discover({"192.168.1.25": ("aa:bb:cc:dd:ee:25", "STALE")}, alive={"192.168.1.25"})
        self.assertEqual(found, {"192.168.1.25": "aa:bb:cc:dd:ee:25"})
        tcp.assert_not_called()

    def test_entry_confirmed_by_kernel_after_probes_is_kept(self):
        before = {"192.168.1.26": ("aa:bb:cc:dd:ee:26", "STALE")}
        after = {"192.168.1.26": ("aa:bb:cc:dd:ee:26", "REACHABLE")}  # fresh ARP reply meanwhile
        found, _ = self._discover(before, tcp_ok=set(), states_after=after)
        self.assertEqual(found, {"192.168.1.26": "aa:bb:cc:dd:ee:26"})

    def test_windows_and_macos_cached_entries_need_proof(self):
        states = {
            "192.168.1.27": ("aa:bb:cc:dd:ee:27", "DYNAMIC"),  # left minutes ago
            "192.168.1.28": ("aa:bb:cc:dd:ee:28", "DYNAMIC"),  # still here, drops ping
            "192.168.1.29": ("aa:bb:cc:dd:ee:29", "STATIC"),  # pings fine
        }
        found, _ = self._discover(states, alive={"192.168.1.29"}, tcp_ok={"192.168.1.28"})
        self.assertEqual(found, {"192.168.1.28": "aa:bb:cc:dd:ee:28", "192.168.1.29": "aa:bb:cc:dd:ee:29"})

    def test_permanent_entry_is_trusted(self):
        found, tcp = self._discover({"192.168.1.1": ("11:22:33:44:55:66", "PERMANENT")})
        self.assertEqual(found, {"192.168.1.1": "11:22:33:44:55:66"})
        tcp.assert_not_called()


if __name__ == "__main__":
    unittest.main()
