"""Tests for the monitoring engine. The checks, the alerts and the clock
are all replaced, so nothing here touches the network or really waits."""

import contextlib
import io
import json
import os
import sys
import tempfile
import threading
import time
import types
import unittest
from concurrent.futures import Future
from unittest.mock import patch

from netwatch import checks, cli, monitor, monitor_cli
from netwatch.monitor import DOWN, UNKNOWN, UP, DeviceState, Monitor
from netwatch.monitor_config import (
    ConfigError, Device, MonitorConfig, parse_config,
)


class FakeClock:
    def __init__(self, start: float = 1000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class InlineExecutor:
    """Runs each job at once, so tests need no real threads."""

    def submit(self, fn, *args):
        future = Future()
        try:
            future.set_result(fn(*args))
        except Exception as exc:
            future.set_exception(exc)
        return future

    def shutdown(self, wait=True):
        pass


def result(up: bool, message: str = "") -> dict:
    return {"status": "up" if up else "down", "attempts": 1,
            "response_time_ms": 1.5 if up else None,
            "message": message or ("replied" if up else "no reply")}


def make_config(*devices: Device, cooldown=300.0, threshold=1):
    return MonitorConfig(list(devices), interval=60.0,
                         alert_cooldown=cooldown,
                         failure_threshold=threshold)


def ping(name: str, interval: float = 60.0) -> Device:
    return Device(name=name, type="ping", host="192.0.2.1",
                  interval=interval)


class Harness:
    """A Monitor with a fake clock, scripted checks and recorded alerts."""

    def __init__(self, devices, script, cooldown=300.0, threshold=1,
                 alerts=True):
        self.clock = FakeClock()
        self.alerts: list[tuple] = []
        self.script = {k: list(v) for k, v in script.items()}
        self.polled: dict[str, int] = {}
        self.monitor = Monitor(
            make_config(*devices, cooldown=cooldown, threshold=threshold),
            check_fn=self.check,
            alert_fn=self.alert if alerts else None,
            clock=self.clock, executor=InlineExecutor(), tick=0.5)

    def alert(self, device, status, message):
        self.alerts.append((device, status, message))

    def check(self, device):
        self.polled[device.name] = self.polled.get(device.name, 0) + 1
        steps = self.script[device.name]
        up = steps.pop(0) if len(steps) > 1 else steps[0]
        return result(up)

    def poll(self, device, seconds=0):
        """Advance the clock, then poll one device once."""
        self.clock.advance(seconds)
        return self.monitor.apply_result(device,
                                         self.monitor.poll_device(device))

    def run_for(self, ticks: int, step: float) -> None:
        """Run the loop for ``ticks`` ticks of ``step`` seconds."""
        count = {"n": 0}

        def idle(_seconds):
            count["n"] += 1
            self.clock.advance(step)
            if count["n"] >= ticks:
                self.monitor.stop()

        self.monitor.idle = idle
        self.monitor.run()


class StateTransitionTests(unittest.TestCase):
    def test_first_poll_up_is_silent(self) -> None:
        state = DeviceState()
        self.assertEqual(state.status, UNKNOWN)
        self.assertIsNone(state.advance(True, 100, 1, 300))
        self.assertEqual(state.status, UP)
        self.assertEqual(state.last_change, 100)
        self.assertEqual(state.last_check, 100)

    def test_up_to_down_alerts_once_then_waits_for_cooldown(self) -> None:
        state = DeviceState()
        state.advance(True, 0, 1, 300)
        self.assertEqual(state.advance(False, 60, 1, 300), "down")
        state.last_alert = 60  # what the engine records after sending
        state.outage_alerted = True
        self.assertEqual(state.status, DOWN)
        self.assertEqual(state.last_change, 60)
        for now in (120, 180, 240, 300, 359):
            self.assertIsNone(state.advance(False, now, 1, 300), now)
        self.assertEqual(state.advance(False, 360, 1, 300), "still_down")

    def test_first_poll_down_alerts(self) -> None:
        state = DeviceState()
        self.assertEqual(state.advance(False, 5, 1, 300), "down")
        self.assertEqual(state.status, DOWN)

    def test_recovery_event_only_after_an_alerted_outage(self) -> None:
        state = DeviceState()
        state.advance(True, 0, 1, 300)
        state.advance(False, 10, 1, 300)
        state.outage_alerted = True
        self.assertEqual(state.advance(True, 70, 1, 300), "recovered")
        self.assertEqual(state.status, UP)
        self.assertEqual(state.last_change, 70)
        self.assertEqual(state.last_outage_seconds, 60)
        self.assertIsNone(state.advance(True, 130, 1, 300))

    def test_no_recovery_event_if_the_outage_was_never_alerted(self) -> None:
        state = DeviceState()
        state.advance(True, 0, 1, 300)
        state.advance(False, 10, 1, 300)  # alert not sent (outage_alerted)
        self.assertIsNone(state.advance(True, 20, 1, 300))
        self.assertEqual(state.status, UP)

    def test_failure_threshold(self) -> None:
        state = DeviceState()
        state.advance(True, 0, 3, 300)
        self.assertIsNone(state.advance(False, 1, 3, 300))
        self.assertIsNone(state.advance(False, 2, 3, 300))
        self.assertEqual(state.status, UP)
        self.assertEqual(state.advance(False, 3, 3, 300), "down")
        self.assertEqual(state.status, DOWN)

    def test_a_success_resets_the_failure_count(self) -> None:
        state = DeviceState()
        state.advance(True, 0, 3, 300)
        state.advance(False, 1, 3, 300)
        state.advance(False, 2, 3, 300)
        state.advance(True, 3, 3, 300)
        self.assertEqual(state.failures, 0)
        self.assertIsNone(state.advance(False, 4, 3, 300))
        self.assertEqual(state.status, UP)

    def test_unknown_stays_unknown_until_the_threshold(self) -> None:
        state = DeviceState()
        self.assertIsNone(state.advance(False, 1, 2, 300))
        self.assertEqual(state.status, UNKNOWN)
        self.assertEqual(state.advance(False, 2, 2, 300), "down")

    def test_flapping_does_not_repeat_alerts_inside_the_cooldown(self) -> None:
        state = DeviceState()
        state.advance(True, 0, 1, 300)
        self.assertEqual(state.advance(False, 10, 1, 300), "down")
        state.last_alert, state.outage_alerted = 10, True
        self.assertEqual(state.advance(True, 20, 1, 300), "recovered")
        state.outage_alerted = False
        self.assertIsNone(state.advance(False, 30, 1, 300))  # in cooldown
        self.assertEqual(state.status, DOWN)
        self.assertIsNone(state.advance(True, 40, 1, 300))  # no recovery

    def test_zero_cooldown_alerts_on_every_failed_poll(self) -> None:
        state = DeviceState()
        self.assertEqual(state.advance(False, 1, 1, 0), "down")
        state.last_alert = 1
        self.assertEqual(state.advance(False, 2, 1, 0), "still_down")


class EngineTests(unittest.TestCase):
    def test_alert_flow_down_cooldown_and_recovery(self) -> None:
        dev = ping("Router")
        h = Harness([dev], {"Router": [True, False]})  # then stays down
        h.poll(dev)
        self.assertEqual(h.alerts, [])
        h.poll(dev, 60)
        self.assertEqual(len(h.alerts), 1)
        name, status, message = h.alerts[0]
        self.assertEqual((name, status), ("Router", "DOWN"))
        self.assertIn("is DOWN", message)
        self.assertIn("192.0.2.1", message)
        for _ in range(4):  # 120s .. 300s after: still inside the cooldown
            h.poll(dev, 60)
        self.assertEqual(len(h.alerts), 1)
        h.poll(dev, 60)  # 300 s after the first alert
        self.assertEqual([a[1] for a in h.alerts], ["DOWN", "DOWN"])
        self.assertIn("still DOWN", h.alerts[1][2])
        h.script["Router"] = [True]
        h.poll(dev, 60)
        self.assertEqual([a[1] for a in h.alerts], ["DOWN", "DOWN", "UP"])
        self.assertIn("back UP", h.alerts[2][2])
        h.poll(dev, 60)
        self.assertEqual(len(h.alerts), 3)  # no more alerts once up

    def test_a_long_outage_sends_one_alert_per_cooldown(self) -> None:
        dev = ping("Router", interval=60)
        h = Harness([dev], {"Router": [False]}, cooldown=300)
        h.run_for(ticks=11, step=60)  # polls at 0, 60 ... 600 seconds
        self.assertEqual(h.polled["Router"], 11)
        self.assertEqual(len(h.alerts), 3)  # at 0, 300 and 600 seconds

    def test_failure_threshold_in_the_engine(self) -> None:
        dev = ping("Router")
        h = Harness([dev], {"Router": [True, False, False, False]},
                    threshold=3)
        for _ in range(3):
            h.poll(dev, 60)
        self.assertEqual(h.alerts, [])
        self.assertEqual(h.monitor.states["Router"].status, UP)
        h.poll(dev, 60)
        self.assertEqual(len(h.alerts), 1)

    def test_no_alert_mode_still_tracks_state(self) -> None:
        dev = ping("Router")
        h = Harness([dev], {"Router": [True, False]}, alerts=False)
        h.poll(dev)
        h.poll(dev, 60)
        h.poll(dev, 400)
        self.assertEqual(h.alerts, [])
        self.assertEqual(h.monitor.states["Router"].status, DOWN)

    def test_a_failing_alert_is_retried_and_never_crashes(self) -> None:
        dev = ping("Router")
        h = Harness([dev], {"Router": [False]})
        calls = []

        def flaky(device, status, message):
            calls.append(status)
            if len(calls) == 1:
                raise RuntimeError("smtp down")

        h.monitor.alert_fn = flaky
        with self.assertLogs("netwatch.monitor", level="ERROR"):
            h.poll(dev)
        self.assertIsNone(h.monitor.states["Router"].last_alert)
        h.poll(dev, 60)  # not marked as sent, so it tries again
        self.assertEqual(calls, ["DOWN", "DOWN"])
        self.assertEqual(h.monitor.states["Router"].last_alert, h.clock.now)

    def test_a_crashing_check_marks_only_that_device_down(self) -> None:
        good, bad = ping("good"), ping("bad")

        def check(device):
            if device.name == "bad":
                raise RuntimeError("boom")
            return result(True)

        clock = FakeClock()
        mon = Monitor(make_config(good, bad), check_fn=check,
                      clock=clock, executor=InlineExecutor())
        with self.assertLogs("netwatch.monitor", level="ERROR"):
            mon.run_once()
        self.assertEqual(mon.states["good"].status, UP)
        self.assertEqual(mon.states["bad"].status, DOWN)
        self.assertIn("check crashed", mon.states["bad"].message)

    def test_a_check_returning_garbage_is_a_failure(self) -> None:
        dev = ping("Router")
        mon = Monitor(make_config(dev), check_fn=lambda d: None,
                      clock=FakeClock(), executor=InlineExecutor())
        with self.assertLogs("netwatch.monitor", level="ERROR"):
            mon.run_once()
        self.assertEqual(mon.states["Router"].status, DOWN)

    def test_per_device_intervals(self) -> None:
        fast, slow = ping("fast", interval=10), ping("slow", interval=30)
        h = Harness([fast, slow], {"fast": [True], "slow": [True]})
        h.run_for(ticks=6, step=10)  # clock 0, 10 ... 50
        self.assertEqual(h.polled["fast"], 6)
        self.assertEqual(h.polled["slow"], 2)  # at 0 and 30

    def test_warning_results_count_as_up(self) -> None:
        dev = Device(name="cert", type="ssl", host="example.com", port=443)
        h = Harness([dev], {"cert": [True]})
        h.monitor.check_fn = lambda d: {"status": "warning",
                                        "message": "expires in 3 days"}
        h.poll(dev)
        self.assertEqual(h.monitor.states["cert"].status, UP)

    def test_state_records_the_last_check_and_change(self) -> None:
        dev = ping("Router")
        h = Harness([dev], {"Router": [True, False]})
        h.poll(dev)
        first = h.clock.now
        h.poll(dev, 60)
        state = h.monitor.states["Router"]
        self.assertEqual(state.last_check, first + 60)
        self.assertEqual(state.last_change, first + 60)
        self.assertEqual(state.message, "no reply")

    def test_run_checks_dispatch_by_type(self) -> None:
        cases = [
            (Device("a", "ping", host="192.0.2.1"), "check_ping"),
            (Device("b", "port", host="192.0.2.1", port=22), "check_port"),
            (Device("c", "http", url="http://example.com"), "check_http"),
            (Device("d", "dns", host="example.com"), "check_dns"),
            (Device("e", "ssl", host="example.com", port=443), "check_ssl"),
        ]
        for device, name in cases:
            with patch.object(checks, name,
                              return_value=result(True)) as fn:
                self.assertEqual(monitor.run_check(device)["status"], "up")
            fn.assert_called_once()


class ThreadingTests(unittest.TestCase):
    def test_a_slow_device_does_not_block_the_others(self) -> None:
        slow, fast = ping("slow", interval=5), ping("fast", interval=0.02)
        counts = {"slow": 0, "fast": 0}

        def check(device):
            counts[device.name] += 1
            if device.name == "slow":
                time.sleep(0.6)
            return result(True)

        mon = Monitor(make_config(slow, fast), check_fn=check, tick=0.01)
        timer = threading.Timer(0.3, mon.stop)
        timer.start()
        mon.run()  # stop() is called after 0.3 s; slow is still running
        timer.cancel()
        self.assertGreaterEqual(counts["fast"], 5)
        self.assertEqual(counts["slow"], 1)
        # Stopping waited for the running check and kept its result.
        self.assertEqual(mon.states["slow"].status, UP)

    def test_stop_before_start_returns_at_once(self) -> None:
        mon = Monitor(make_config(ping("a")), check_fn=lambda d: result(True),
                      executor=InlineExecutor())
        mon.stop()
        mon.run()
        self.assertEqual(mon.states["a"].status, UNKNOWN)


class StateFileTests(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.path = os.path.join(self.dir.name, "state.json")

    def test_state_is_saved_and_formatted(self) -> None:
        up, down = ping("Router"), ping("NAS")
        clock = FakeClock()
        mon = Monitor(
            make_config(up, down),
            check_fn=lambda d: result(d.name == "Router"),
            alert_fn=lambda *a: None, clock=clock,
            executor=InlineExecutor(), state_file=self.path)
        mon.run_once()
        clock.advance(90)
        data = monitor.read_state_file(self.path)
        by_name = {d["name"]: d for d in data["devices"]}
        self.assertEqual(by_name["Router"]["status"], UP)
        self.assertEqual(by_name["NAS"]["status"], DOWN)
        text = monitor.format_status(data, now=clock.now)
        self.assertIn("Router", text)
        self.assertIn("NAS", text)
        self.assertIn("1m 30s ago", text)
        self.assertIn("no reply", text)

    def test_reading_a_missing_or_wrong_file(self) -> None:
        with self.assertRaises(OSError):
            monitor.read_state_file(self.path)
        with open(self.path, "w") as handle:
            handle.write('{"hello": 1}')
        with self.assertRaises(ValueError):
            monitor.read_state_file(self.path)

    def test_a_bad_state_path_does_not_crash(self) -> None:
        bad = os.path.join(self.dir.name, "missing-dir", "state.json")
        with self.assertLogs("netwatch.monitor", level="ERROR"):
            monitor.write_state_file(bad, {"devices": []})

    def test_format_duration(self) -> None:
        self.assertEqual(monitor.format_duration(5), "5s")
        self.assertEqual(monitor.format_duration(200), "3m 20s")
        self.assertEqual(monitor.format_duration(7500), "2h 05m")
        self.assertEqual(monitor.format_duration(200000), "2d 7h")
        self.assertEqual(monitor.format_duration(-4), "0s")


def valid_config(**extra) -> dict:
    data = {"devices": [
        {"name": "Router", "type": "ping", "host": "192.168.1.1"},
        {"name": "Web", "type": "http", "url": "https://example.com",
         "interval": 30},
        {"name": "SSH", "type": "port", "host": "10.0.0.5", "port": 22},
        {"name": "DNS", "type": "dns", "host": "example.com"},
        {"name": "Cert", "type": "ssl", "host": "example.com"},
    ]}
    data.update(extra)
    return data


class ConfigTests(unittest.TestCase):
    def test_defaults_and_per_device_interval(self) -> None:
        cfg = parse_config(valid_config())
        self.assertEqual(cfg.interval, 60.0)
        self.assertEqual(cfg.alert_cooldown, 300.0)
        self.assertEqual(cfg.failure_threshold, 1)
        intervals = {d.name: d.interval for d in cfg.devices}
        self.assertEqual(intervals["Router"], 60.0)
        self.assertEqual(intervals["Web"], 30.0)
        self.assertEqual({d.name: d.port for d in cfg.devices}["Cert"], 443)

    def test_overrides_replace_the_file_values(self) -> None:
        cfg = parse_config(valid_config(interval=120), interval=30,
                           cooldown=10, failures=2)
        self.assertEqual(cfg.interval, 30.0)
        self.assertEqual(cfg.alert_cooldown, 10.0)
        self.assertEqual(cfg.failure_threshold, 2)
        intervals = {d.name: d.interval for d in cfg.devices}
        self.assertEqual(intervals["Router"], 30.0)  # global replaced
        self.assertEqual(intervals["Web"], 30.0)  # its own value is 30

    def test_invalid_configs_give_clear_errors(self) -> None:
        def broken(devices=None, **top):
            data = valid_config(**top)
            if devices is not None:
                data["devices"] = devices
            return data

        cases = {
            "list": [],
            "no devices": broken(devices=[]),
            "unknown option": broken(intervall=5),
            "bad interval": broken(interval=0),
            "string interval": broken(interval="fast"),
            "negative cooldown": broken(alert_cooldown=-1),
            "zero failures": broken(failure_threshold=0),
            "no name": broken(devices=[{"type": "ping", "host": "1.1.1.1"}]),
            "bad type": broken(devices=[
                {"name": "x", "type": "icmp", "host": "1.1.1.1"}]),
            "missing host": broken(devices=[{"name": "x", "type": "ping"}]),
            "missing port": broken(devices=[
                {"name": "x", "type": "port", "host": "1.1.1.1"}]),
            "bad port": broken(devices=[
                {"name": "x", "type": "port", "host": "1.1.1.1",
                 "port": 70000}]),
            "bad host": broken(devices=[
                {"name": "x", "type": "ping", "host": "bad host"}]),
            "bad url": broken(devices=[
                {"name": "x", "type": "http", "url": "ftp://x.com"}]),
            "unknown device option": broken(devices=[
                {"name": "x", "type": "ping", "host": "1.1.1.1", "oops": 1}]),
            "duplicate names": broken(devices=[
                {"name": "x", "type": "ping", "host": "1.1.1.1"},
                {"name": "X", "type": "ping", "host": "1.1.1.2"}]),
        }
        for label, data in cases.items():
            with self.assertRaises(ConfigError, msg=label):
                parse_config(data)

    def test_loading_files(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            good = os.path.join(folder, "good.json")
            with open(good, "w", encoding="utf-8") as handle:
                json.dump(valid_config(), handle)
            from netwatch.monitor_config import load_config
            self.assertEqual(len(load_config(good).devices), 5)
            bad = os.path.join(folder, "bad.json")
            with open(bad, "w") as handle:
                handle.write("{not json")
            with self.assertRaisesRegex(ConfigError, "not valid JSON"):
                load_config(bad)
            with self.assertRaisesRegex(ConfigError, "cannot read"):
                load_config(os.path.join(folder, "nope.json"))

    def test_the_example_config_is_valid(self) -> None:
        from netwatch.monitor_config import load_config
        here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        cfg = load_config(os.path.join(here, "monitor.example.json"))
        self.assertEqual(len(cfg.devices), 5)


class AlertFunctionTests(unittest.TestCase):
    def test_falls_back_to_logging_without_an_alerts_module(self) -> None:
        with patch.dict(sys.modules, {"netwatch.alerts": None}):
            fn = monitor.default_alert_fn()
        self.assertIs(fn, monitor.log_alert)
        with self.assertLogs("netwatch.monitor", level="WARNING") as logs:
            fn("Router", "DOWN", "Router is DOWN")
        self.assertIn("Router is DOWN", logs.output[0])

    def test_uses_send_alert_from_the_alerts_module(self) -> None:
        fake = types.ModuleType("netwatch.alerts")
        fake.send_alert = lambda device, status, message: None
        with patch.dict(sys.modules, {"netwatch.alerts": fake}):
            self.assertIs(monitor.default_alert_fn(), fake.send_alert)


class CommandLineTests(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.config = os.path.join(self.dir.name, "monitor.json")
        self.state = os.path.join(self.dir.name, "state.json")
        with open(self.config, "w") as handle:
            json.dump({"devices": [
                {"name": "SSH", "type": "port", "host": "192.0.2.5",
                 "port": 22, "retries": 0},
            ]}, handle)

    def run_cli(self, argv):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), \
                contextlib.redirect_stderr(err):
            code = cli.main(argv)
        return code, out.getvalue(), err.getvalue()

    def test_interval_option(self) -> None:
        args = cli.build_parser().parse_args(["monitor", "-i", "30"])
        self.assertEqual(args.interval, 30.0)
        self.assertFalse(args.no_alert)
        args = cli.build_parser().parse_args(["monitor", "--no-alert"])
        self.assertTrue(args.no_alert)
        self.assertIsNone(args.interval)

    def test_monitor_once_then_status(self) -> None:
        argv = ["monitor", "-c", self.config, "--once", "--no-alert",
                "--state-file", self.state]
        with patch.object(checks, "_connect",
                          side_effect=ConnectionRefusedError()):
            code, out, _ = self.run_cli(argv)
        self.assertEqual(code, 2)  # something is DOWN
        self.assertIn("SSH", out)
        self.assertIn("DOWN", out)
        code, out, _ = self.run_cli(["status", "--state-file", self.state])
        self.assertEqual(code, 0)
        self.assertIn("connection refused", out)
        code, out, _ = self.run_cli(["status", "--state-file", self.state,
                                     "--json"])
        self.assertEqual(json.loads(out)["devices"][0]["status"], "DOWN")

    def test_monitor_once_all_up_exits_zero(self) -> None:
        with patch.object(checks, "_connect"):
            code, out, _ = self.run_cli(
                ["monitor", "-c", self.config, "--once", "--state-file",
                 self.state, "-i", "30"])
        self.assertEqual(code, 0)
        self.assertIn("UP", out)

    def test_bad_config_is_reported_not_raised(self) -> None:
        code, _, err = self.run_cli(
            ["monitor", "-c", os.path.join(self.dir.name, "nope.json")])
        self.assertEqual(code, 2)
        self.assertIn("config error", err)

    def test_status_without_a_state_file(self) -> None:
        code, _, err = self.run_cli(["status", "--state-file", self.state])
        self.assertEqual(code, 2)
        self.assertIn("Start the monitor first", err)

    def test_ctrl_c_handler_stops_the_loop(self) -> None:
        # run_monitor installs a SIGINT handler that calls Monitor.stop().
        started = {}

        class Fake:
            stopping = False

            def __init__(self, *a, **k):
                started["monitor"] = self

            def stop(self):
                self.stopping = True

            def run(self):
                import signal
                handler = signal.getsignal(signal.SIGINT)
                handler(signal.SIGINT, None)
                started["stopped"] = self.stopping

        args = cli.build_parser().parse_args(
            ["monitor", "-c", self.config, "--no-alert"])
        with patch.object(monitor_cli.engine, "Monitor", Fake):
            code = monitor_cli.run_monitor(args)
        self.assertEqual(code, 0)
        self.assertTrue(started["stopped"])


if __name__ == "__main__":
    unittest.main()
