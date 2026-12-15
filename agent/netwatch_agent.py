#!/usr/bin/env python3
"""NetWatch LAN agent.

Runs inside the local network, discovers and measures devices, captures packets
to detect attacks, uploads results to the dashboard over HTTPS (HMAC-signed),
and applies block / ARP-protection commands sent back from the dashboard.

    sudo NETWATCH_SERVER=https://your-app.vercel.app NETWATCH_API_KEY=... python3 netwatch_agent.py
    NETWATCH_API_KEY=... python3 netwatch_agent.py --simulate --backfill 24   # demo without a lab
"""

from __future__ import annotations

import ipaddress
import logging
import queue
import signal
import socket
import sys
import threading
import time
from datetime import datetime, timezone

import psutil

from netwatch import __version__, config, defence, discovery, latency, netinfo, portscan, tools
from netwatch import platform as plat
from netwatch.api import Api, ApiError
from netwatch.presence import PresenceTracker

log = logging.getLogger("netwatch")


class Agent:
    def __init__(self, cfg: config.Config):
        self.cfg = cfg
        self.api = Api(cfg.server, cfg.api_key)
        self.stop = threading.Event()
        self.cmd_wakeup = threading.Event()
        self.lock = threading.Lock()
        self.pending_ports: list[dict] = []
        self.pending_alerts: list[dict] = []
        self.devices: dict[str, str] = {}  # ip -> mac reported online after the last sweep
        # keeps a device online until it misses 2 sweeps in a row (stops Wi-Fi flapping)
        self.presence = PresenceTracker(grace_sweeps=2)
        self.last_scan: dict[str, float] = {}
        self.scan_queue: queue.Queue[str] = queue.Queue()
        self.cmd_pool_busy = threading.Semaphore(2)
        self.detector = None
        self.sim = None

        if cfg.simulate:
            from netwatch.simulator import AGENT_IP, GATEWAY, SUBNET, SimulatedLAN

            self.sim = SimulatedLAN()
            self.iface, self.gateway, self.own_ip, self.own_mac = "eth0", GATEWAY, AGENT_IP, None
            self.network = ipaddress.ip_network(SUBNET)
            return

        gw, iface = netinfo.default_route()
        self.iface = cfg.iface or iface
        self.gateway = cfg.gateway or gw
        if not self.iface:
            sys.exit("Could not find a network interface; pass --iface")
        self.own_ip, net, self.own_mac = netinfo.iface_network(self.iface)
        try:
            self.network = ipaddress.ip_network(cfg.subnet, strict=False) if cfg.subnet else net
        except ValueError as e:
            sys.exit(f"Invalid --subnet '{cfg.subnet}': {e}")
        if self.network is None:
            sys.exit(f"Interface {self.iface} has no IPv4 address; pass --subnet")
        if self.network.num_addresses > 1024 and not cfg.allow_large:
            near = ipaddress.ip_network(f"{self.own_ip}/24", strict=False) if self.own_ip else "a.b.c.0/24"
            sys.exit(
                f"\nThis network ({self.network}) has {self.network.num_addresses} addresses, so NetWatch will not "
                "sweep all of it (campus/office networks belong to someone else).\n"
                f"To monitor only the {near} part around this computer, if you are allowed to:\n"
                f"  * installer:  add NETWATCH_SUBNET={near} before 'bash' in the install command\n"
                f"  * start.sh:   ./start.sh --subnet {near}\n"
                "Or pass --allow-large to sweep the whole network."
            )

    # ------------------------------------------------------------------ info
    def agent_info(self) -> dict:
        return {
            "hostname": socket.gethostname() if not self.sim else "netwatch-sim",
            "iface": self.iface,
            "subnet": str(self.network),
            "gateway_ip": self.gateway,
            "ip": self.own_ip,
            "version": __version__,
            "mode": "simulate" if self.sim else ("root" if netinfo.is_root() else "unprivileged"),
        }

    # ------------------------------------------------------------------ threads
    def _scan_worker(self):
        while not self.stop.is_set():
            try:
                ip = self.scan_queue.get(timeout=1)
            except queue.Empty:
                continue
            try:
                log.info("port scan %s", ip)
                ports = portscan.scan(ip)
                with self.lock:
                    self.pending_ports.append({"ip": ip, "ports": ports})
                    self.last_scan[ip] = time.monotonic()
            except Exception as e:  # noqa: BLE001
                log.warning("port scan of %s failed: %s", ip, e)

    def _command_loop(self):
        while not self.stop.is_set():
            self.cmd_wakeup.wait(self.cfg.tick)
            self.cmd_wakeup.clear()
            if self.stop.is_set():
                break
            try:
                cmds = self.api.commands()
            except ApiError as e:
                log.debug("command poll failed: %s", e)
                continue
            for cmd in cmds:
                if self.stop.is_set():
                    break
                self.cmd_pool_busy.acquire()
                threading.Thread(target=self._run_command, args=(cmd,), daemon=True).start()

    def _run_command(self, cmd: dict):
        try:
            log.info("command #%s %s %s", cmd["id"], cmd["type"], cmd.get("target") or "")
            ok, result = self.execute(cmd)
        except Exception as e:  # noqa: BLE001
            ok, result = False, {"error": str(e)}
        finally:
            self.cmd_pool_busy.release()
        try:
            self.api.report(cmd["id"], ok, result)
        except ApiError as e:
            log.warning("could not report command result: %s", e)

    def execute(self, cmd: dict) -> tuple[bool, object]:
        t, target, params = cmd["type"], cmd.get("target"), cmd.get("params") or {}
        if self.sim:
            ok, res = self.sim.handle(cmd)
            if ok or not (isinstance(res, dict) and res.get("error") == "not simulated"):
                if ok and t == "scan":
                    with self.lock:
                        self.pending_ports.append({"ip": target, "ports": res["ports"]})
                return ok, res
        if t == "block":
            if target in (self.own_ip, self.gateway):
                raise ValueError(f"refusing to block {target}: it is the agent machine or the gateway")
            return True, defence.block(target, params.get("mac"))
        if t == "unblock":
            return True, defence.unblock(target, params.get("mac"))
        if t == "arp_protect":
            return True, defence.arp_protect(target, self.iface, self.devices.get(target))
        if t == "arp_unprotect":
            return True, defence.arp_unprotect(target, self.iface)
        if t == "ping":
            return True, tools.ping(target)
        if t == "traceroute":
            return True, tools.traceroute(target)
        if t == "dns":
            return True, tools.dns_lookup(target, params.get("record", "A"))
        if t == "speedtest":
            return True, tools.speedtest()
        if t == "scan":
            ports = portscan.scan(target)
            with self.lock:
                self.pending_ports.append({"ip": target, "ports": ports})
                self.last_scan[target] = time.monotonic()
            return True, {"ip": target, "ports": ports}
        return False, {"error": f"unknown command {t}"}

    # ------------------------------------------------------------------ upload
    def send(self, payload: dict) -> dict | None:
        try:
            resp = self.api.ingest(payload)
        except ApiError as e:
            log.error("%s", e)
            # keep alerts and port results for the next attempt (bounded to avoid unbounded growth)
            with self.lock:
                self.pending_alerts = (payload.get("alerts", []) + self.pending_alerts)[-500:]
                self.pending_ports = (payload.get("ports", []) + self.pending_ports)[-100:]
            return None
        if self.detector and "trusted_macs" in resp:
            self.detector.set_trusted(resp["trusted_macs"])
        if resp.get("pending_commands"):
            self.cmd_wakeup.set()
        return resp

    def _drain(self, payload: dict):
        with self.lock:
            if self.pending_ports:
                payload["ports"], self.pending_ports = self.pending_ports, []
            if self.pending_alerts:
                payload.setdefault("alerts", []).extend(self.pending_alerts)
                self.pending_alerts = []

    # ------------------------------------------------------------------ real mode
    def run(self):
        log.info("NetWatch agent %s -> %s", __version__, self.cfg.server)
        log.info("interface %s  subnet %s  gateway %s  own ip %s", self.iface, self.network, self.gateway, self.own_ip)
        threading.Thread(target=self._command_loop, daemon=True, name="commands").start()
        if self.sim:
            return self.run_simulated()

        root = netinfo.is_root()
        if plat.IS_WINDOWS:
            if plat.is_admin():
                log.info("running as Administrator: firewall blocking is available (packet capture is Linux-only)")
            else:
                log.warning("not running as Administrator: no firewall blocking. Start PowerShell with 'Run as administrator'.")
        elif not root:
            log.warning("not running as root: using ping sweep, no packet capture, no blocking. Use sudo for full features.")
        if root and not self.cfg.no_sniff:
            from netwatch.detector import Detector

            self.detector = Detector(self.cfg, self.network, self.gateway, self.own_ip)
            self.detector.own_mac = (self.own_mac or "").lower() or None
            if self.own_ip and self.detector.own_mac:
                self.detector.learn({self.own_ip: self.detector.own_mac})
            try:
                self.detector.start(self.iface)
            except Exception as e:  # noqa: BLE001
                log.warning("packet capture unavailable: %s", e)
                self.detector = None
        if not self.cfg.no_portscan:
            threading.Thread(target=self._scan_worker, daemon=True, name="portscan").start()
            if not portscan.nmap_available():
                log.info("nmap not found: using the built-in Python port scanner")

        counters = psutil.net_io_counters(pernic=True).get(self.iface)
        last_t = time.monotonic()
        tick = 0
        try:
            while not self.stop.is_set():
                started = time.monotonic()
                payload: dict = {"agent": self.agent_info()}

                if tick % self.cfg.discovery_every == 0:
                    seen = discovery.discover(self.network, self.iface, self.own_ip, self.own_mac)
                    if self.detector:
                        self.detector.learn(seen)  # the detector only learns from real replies
                    # devices that missed just one sweep stay online (see netwatch/presence.py)
                    found = self.presence.update(seen)
                    new_ips = [ip for ip in found if ip not in self.devices]
                    names = discovery.resolve_hostnames(new_ips) if new_ips else {}
                    self.devices = found
                    with netinfo._host_lock:  # noqa: SLF001
                        cached_names = {ip: netinfo._host_cache.get(ip) for ip in found}  # noqa: SLF001
                    payload["full_sweep"] = True
                    payload["devices"] = [
                        {
                            "ip": ip,
                            "mac": mac,
                            "vendor": netinfo.vendor_for(mac),
                            "hostname": names.get(ip) or cached_names.get(ip),
                            "up": True,
                            "is_gateway": ip == self.gateway,
                        }
                        for ip, mac in found.items()
                    ]
                    targets = {"gateway": self.gateway} if self.gateway else {}
                    targets["internet"] = self.cfg.internet_target
                    targets.update({ip: ip for ip in found if ip not in (self.own_ip, self.gateway)})
                    payload["latency"] = latency.measure_many(targets, count=3)
                    # queue port scans that are due (only scan devices that answered this sweep)
                    if not self.cfg.no_portscan:
                        now_mono = time.monotonic()
                        with self.lock:
                            for ip in seen:
                                if now_mono - self.last_scan.get(ip, -self.cfg.portscan_interval - 1) > self.cfg.portscan_interval:
                                    self.last_scan[ip] = now_mono
                                    self.scan_queue.put(ip)
                    held = len(found) - len(seen)
                    log.info("sweep: %d devices up%s", len(found), f" ({held} held after a missed sweep)" if held else "")
                elif tick % self.cfg.latency_every == 0:
                    t = {"internet": self.cfg.internet_target}
                    if self.gateway:
                        t["gateway"] = self.gateway
                    payload["latency"] = latency.measure_many(t, count=4)

                now_counters = psutil.net_io_counters(pernic=True).get(self.iface)
                now_t = time.monotonic()
                if counters and now_counters:
                    interval_s = max(0.1, round(now_t - last_t, 2))
                    payload["bandwidth"] = {
                        "iface": {
                            "name": self.iface,
                            "bytes_in": max(0, now_counters.bytes_recv - counters.bytes_recv),
                            "bytes_out": max(0, now_counters.bytes_sent - counters.bytes_sent),
                            "interval_s": interval_s,
                        }
                    }
                counters, last_t = now_counters, now_t
                if self.detector:
                    devs, proto, alerts = self.detector.collect()
                    payload.setdefault("bandwidth", {})["devices"] = devs
                    payload["protocols"] = proto
                    if alerts:
                        payload["alerts"] = alerts
                self._drain(payload)
                self.send(payload)
                tick += 1
                self.stop.wait(max(0.5, self.cfg.tick - (time.monotonic() - started)))
        finally:
            if self.detector:
                self.detector.stop()

    # ------------------------------------------------------------------ simulated mode
    def run_simulated(self):
        sim = self.sim
        log.info("SIMULATION MODE: no packets are sent; a virtual LAN %s is reported", self.network)
        if self.cfg.backfill_hours > 0:
            self.backfill(self.cfg.backfill_hours)
        tick = 0
        while not self.stop.is_set():
            started = time.monotonic()
            wall = time.time()
            payload: dict = {"agent": self.agent_info()}
            if tick % self.cfg.discovery_every == 0:
                payload["devices"] = self.presence.update_records(sim.sweep(change=tick > 0))
                payload["full_sweep"] = True
                payload["latency"] = sim.latency(wall, devices=True)
                if tick == 0:
                    payload["ports"] = sim.ports()
            elif tick % self.cfg.latency_every == 0:
                payload["latency"] = sim.latency(wall, devices=False)
            iface, devs, proto = sim.bandwidth(wall, self.cfg.tick)
            payload["bandwidth"] = {"iface": iface, "devices": devs}
            payload["protocols"] = proto
            alerts = sim.attacks(wall)
            if alerts:
                # an attacker that just appeared shows up in the device list too
                payload["devices"] = sim.sweep(change=False)
                payload["full_sweep"] = True
                payload["alerts"] = alerts
            self._drain(payload)
            self.send(payload)
            tick += 1
            self.stop.wait(max(0.5, self.cfg.tick - (time.monotonic() - started)))

    def backfill(self, hours: float):
        sim = self.sim
        step = 300.0
        start = time.time() - hours * 3600
        n = int(hours * 3600 / step)
        log.info("back-filling %d samples (%.0f hours of history)…", n, hours)
        first = True
        for i in range(n):
            ts = start + i * step
            iface, devs, proto = sim.bandwidth(ts, step)
            payload = {
                "ts": datetime.fromtimestamp(ts, timezone.utc).isoformat(),
                "devices": sim.sweep(change=not first),
                "latency": sim.latency(ts, devices=True),
                "bandwidth": {"iface": iface, "devices": devs},
                "protocols": proto,
            }
            if first:
                payload["ports"] = sim.ports()
                first = False
            if self.send(payload) is None:
                log.error("back-fill aborted")
                return
            if self.stop.is_set():
                return
            if i % 50 == 0:
                log.info("  %d/%d", i, n)
        log.info("back-fill done")


def main():
    cfg = config.load()
    logging.basicConfig(
        level=logging.DEBUG if cfg.verbose else logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%H:%M:%S",
    )
    logging.getLogger("scapy").setLevel(logging.ERROR)
    agent = Agent(cfg)

    def shutdown(*_):
        log.info("stopping…")
        agent.stop.set()
        agent.cmd_wakeup.set()
        if agent.detector:
            agent.detector.stop()

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)
    agent.run()


if __name__ == "__main__":
    main()
