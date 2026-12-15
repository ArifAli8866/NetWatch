"""Monitoring engine: polls devices, tracks UP/DOWN and throttles alerts.

Each device is polled on its own schedule in a thread pool, so a slow or
broken device never delays the others. Results are applied one at a time
in the main loop, which keeps the state logic simple and thread safe.

Alerts go through one function, ``send_alert(device, status, message)``:
``device`` is the device name, ``status`` is "DOWN" or "UP". It is taken
from ``netwatch/alerts.py`` when that module exists, otherwise the alert
is written to the log.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import asdict, dataclass
from typing import Any, Callable

from . import checks
from .monitor_config import Device, MonitorConfig

log = logging.getLogger("netwatch.monitor")

UP, DOWN, UNKNOWN = "UP", "DOWN", "UNKNOWN"
EVENT_DOWN = "down"  # the device just went DOWN
EVENT_STILL_DOWN = "still_down"  # DOWN for a while: repeat after cooldown
EVENT_RECOVERED = "recovered"  # the device came back UP
DEFAULT_STATE_FILE = "netwatch-state.json"
OK_STATUSES = ("up", "warning")  # check results that count as UP


def format_duration(seconds: float) -> str:
    """5 -> '5s', 200 -> '3m 20s', 7500 -> '2h 05m'."""
    secs = int(max(0, seconds))
    if secs < 60:
        return f"{secs}s"
    mins, secs = divmod(secs, 60)
    if mins < 60:
        return f"{mins}m {secs:02d}s"
    hours, mins = divmod(mins, 60)
    if hours < 24:
        return f"{hours}h {mins:02d}m"
    days, hours = divmod(hours, 24)
    return f"{days}d {hours}h"


# --------------------------------------------------------------------------
# State tracking
# --------------------------------------------------------------------------

@dataclass
class DeviceState:
    """Everything the engine remembers about one device."""

    status: str = UNKNOWN
    failures: int = 0  # consecutive failed polls
    last_check: float | None = None
    last_change: float | None = None  # when status last changed
    last_alert: float | None = None  # when an alert was last sent
    outage_alerted: bool = False  # was an alert sent for this outage?
    down_since: float | None = None
    last_outage_seconds: float = 0.0
    message: str = ""
    response_time_ms: float | None = None
    attempts: int = 0

    def advance(self, ok: bool, now: float, threshold: int,
                cooldown: float) -> str | None:
        """Apply one poll result. Returns the alert event to send, if any.

        UNKNOWN -> UP is silent. A device is DOWN after ``threshold``
        failed polls in a row. While it stays DOWN an alert repeats at most
        once per ``cooldown`` seconds, and one recovery event is returned
        when it comes back (only if a DOWN alert was sent for the outage).
        """
        self.last_check = now
        if ok:
            self.failures = 0
            was = self.status
            if was == UP:
                return None
            self.status = UP
            self.last_change = now
            if was != DOWN:
                return None
            down_at = now if self.down_since is None else self.down_since
            self.last_outage_seconds = now - down_at
            self.down_since = None
            return EVENT_RECOVERED if self.outage_alerted else None
        self.failures += 1
        if self.failures < threshold:
            return None
        due = self.last_alert is None or now - self.last_alert >= cooldown
        if self.status != DOWN:
            self.status = DOWN
            self.last_change = now
            self.down_since = now
            self.outage_alerted = False
            return EVENT_DOWN if due else None
        return EVENT_STILL_DOWN if due else None


# --------------------------------------------------------------------------
# Running one check, and sending alerts
# --------------------------------------------------------------------------

def run_check(device: Device) -> dict:
    """Run the check that matches the device type (see checks.py)."""
    options = {"timeout": device.timeout, "retries": device.retries}
    if device.type == "ping":
        return checks.check_ping(device.host, **options)
    if device.type == "port":
        return checks.check_port(device.host, device.port, **options)
    if device.type == "http":
        return checks.check_http(device.url, **options)
    if device.type == "dns":
        return checks.check_dns(device.host, **options)
    return checks.check_ssl(device.host, device.port,
                            warn_days=device.warn_days, **options)


def _crash_result(exc: BaseException) -> dict:
    """The result recorded when a check itself blew up."""
    return {"status": "down", "response_time_ms": None, "attempts": 0,
            "message": f"check crashed ({type(exc).__name__})"}


def log_alert(device: str, status: str, message: str) -> None:
    """Fallback alert: write it to the log."""
    log.warning("ALERT [%s] %s: %s", status, device, message)


def default_alert_fn() -> Callable[[str, str, str], Any]:
    """Use alerts.send_alert when the alerts module exists, else the log."""
    try:
        from .alerts import send_alert
    except ImportError:
        log.info("no alerts module found: alerts are only logged")
        return log_alert
    return send_alert


# --------------------------------------------------------------------------
# State file (read by the `status` command)
# --------------------------------------------------------------------------

def write_state_file(path: str, snapshot: dict) -> None:
    """Write the state atomically so a reader never sees half a file."""
    tmp = f"{path}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as handle:
            json.dump(snapshot, handle, indent=2)
        os.replace(tmp, path)
    except OSError as exc:
        log.error("could not write state file %s: %s", path, exc)


def read_state_file(path: str) -> dict:
    """Read the state file. Raises OSError or ValueError if unusable."""
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict) or "devices" not in data:
        raise ValueError("not a NetWatch state file")
    return data


def format_status(snapshot: dict, now: float | None = None) -> str:
    """Render the state file as a table for `netwatch status`."""
    now = time.time() if now is None else now

    def ago(stamp: float | None) -> str:
        return "never" if stamp is None else \
            f"{format_duration(now - stamp)} ago"

    rows = [["NAME", "TYPE", "TARGET", "STATUS", "SINCE", "LAST CHECK",
             "RESPONSE", "MESSAGE"]]
    for dev in snapshot["devices"]:
        ms = dev.get("response_time_ms")
        rows.append([
            dev["name"], dev["type"], dev["target"], dev["status"],
            ago(dev.get("last_change")), ago(dev.get("last_check")),
            "-" if ms is None else f"{ms} ms", dev.get("message", ""),
        ])
    widths = [max(len(row[i]) for row in rows) for i in range(7)]
    lines = ["  ".join(cell.ljust(widths[i]) for i, cell in enumerate(row[:7]))
             + "  " + row[7] for row in rows]
    updated = snapshot.get("updated")
    head = f"Monitor state updated {ago(updated)}"
    return "\n".join([head, ""] + [line.rstrip() for line in lines])


# --------------------------------------------------------------------------
# The engine
# --------------------------------------------------------------------------

class Monitor:
    """Polls every configured device and alerts on state changes.

    ``check_fn``, ``alert_fn``, ``clock`` and ``executor`` can be replaced
    (the tests do). ``alert_fn=None`` tracks state but sends no alerts.
    """

    def __init__(self, config: MonitorConfig,
                 check_fn: Callable[[Device], dict] = run_check,
                 alert_fn: Callable[[str, str, str], Any] | None = None,
                 clock: Callable[[], float] = time.time,
                 executor: Any = None, state_file: str | None = None,
                 tick: float = 0.5) -> None:
        self.config = config
        self.check_fn = check_fn
        self.alert_fn = alert_fn
        self.clock = clock
        self.executor = executor
        self.state_file = state_file
        self.tick = tick
        self.idle: Callable[[float], Any] | None = None
        self.states = {d.name: DeviceState() for d in config.devices}
        self._stop = threading.Event()

    # -- control -----------------------------------------------------------

    def stop(self) -> None:
        """Ask run() to stop after the checks that are running finish."""
        self._stop.set()

    @property
    def stopping(self) -> bool:
        return self._stop.is_set()

    # -- polling -----------------------------------------------------------

    def poll_device(self, device: Device) -> dict:
        """Run one check. Never raises, whatever the check does."""
        try:
            result = self.check_fn(device)
            if not isinstance(result, dict) or "status" not in result:
                raise ValueError("check returned no status")
            return result
        except Exception as exc:
            log.exception("check for %s crashed", device.name)
            return _crash_result(exc)

    def apply_result(self, device: Device, result: dict) -> str | None:
        """Update the device's state from a check result and send alerts."""
        now = self.clock()
        state = self.states[device.name]
        before = state.status
        ok = result.get("status") in OK_STATUSES
        state.message = str(result.get("message", ""))
        state.response_time_ms = result.get("response_time_ms")
        raw_attempts = result.get("attempts")
        try:
            state.attempts = int(raw_attempts or 0)
        except (TypeError, ValueError):
            state.attempts = 0
        event = state.advance(ok, now, self.config.failure_threshold,
                              self.config.alert_cooldown)
        if state.status != before:
            log.info("%s (%s): %s -> %s", device.name, device.target,
                     before, state.status)
        if event:
            self._notify(device, event, now)
        return event

    def _notify(self, device: Device, event: str, now: float) -> None:
        if self.alert_fn is None:
            return
        state = self.states[device.name]
        name = f"{device.name} ({device.target})"
        if event == EVENT_RECOVERED:
            status = UP
            message = (f"{name} is back UP after "
                       f"{format_duration(state.last_outage_seconds)}")
        elif event == EVENT_STILL_DOWN:
            status = DOWN
            down_at = now if state.down_since is None else state.down_since
            message = (f"{name} is still DOWN after "
                       f"{format_duration(now - down_at)}"
                       f": {state.message}")
        else:
            status = DOWN
            message = f"{name} is DOWN: {state.message}"
        try:
            self.alert_fn(device.name, status, message)
        except Exception:
            # Not marked as sent, so the next poll tries again.
            log.exception("sending the %s alert for %s failed",
                          status, device.name)
            return
        if event == EVENT_RECOVERED:
            state.outage_alerted = False
        else:
            state.last_alert = now
            state.outage_alerted = True

    # -- running -----------------------------------------------------------

    def _new_pool(self) -> Any:
        if self.executor is not None:
            return self.executor
        workers = min(32, max(4, len(self.config.devices)))
        return ThreadPoolExecutor(max_workers=workers,
                                  thread_name_prefix="netwatch-poll")

    def _collect(self, inflight: dict, wait: bool = False) -> bool:
        """Apply the results of finished polls. Returns True if any."""
        changed = False
        for name, (device, future) in list(inflight.items()):
            if not (wait or future.done()):
                continue
            del inflight[name]
            try:
                result = future.result()
            except Exception as exc:  # e.g. the worker was cancelled
                log.exception("poll of %s failed", name)
                result = _crash_result(exc)
            self.apply_result(device, result)
            changed = True
        return changed

    def run_once(self) -> None:
        """Poll every device one time and wait for the results."""
        pool = self._new_pool()
        try:
            inflight = {d.name: (d, pool.submit(self.poll_device, d))
                        for d in self.config.devices}
            self._collect(inflight, wait=True)
        finally:
            if self.executor is None:
                pool.shutdown(wait=True)
            self.save_state()

    def run(self) -> None:
        """Poll forever, each device on its own interval, until stop()."""
        devices = self.config.devices
        pool = self._new_pool()
        next_due = {d.name: self.clock() for d in devices}
        inflight: dict[str, tuple[Device, Future]] = {}
        log.info("monitoring %d device(s)", len(devices))
        try:
            while not self._stop.is_set():
                now = self.clock()
                for device in devices:
                    if (device.name not in inflight
                            and next_due[device.name] <= now):
                        inflight[device.name] = (
                            device, pool.submit(self.poll_device, device))
                        next_due[device.name] = now + device.interval
                if self._collect(inflight):
                    self.save_state()
                (self.idle or self._stop.wait)(self.tick)
        finally:
            # Let the checks that are already running finish and keep
            # their results.
            self._collect(inflight, wait=True)
            if self.executor is None:
                pool.shutdown(wait=True)
            self.save_state()
            log.info("monitoring stopped")

    # -- state -------------------------------------------------------------

    def snapshot(self) -> dict:
        """The current state of every device, ready to save as JSON."""
        return {
            "updated": self.clock(),
            "devices": [
                {"name": d.name, "type": d.type, "target": d.target,
                 "interval": d.interval, **asdict(self.states[d.name])}
                for d in self.config.devices
            ],
        }

    def save_state(self) -> None:
        if self.state_file:
            write_state_file(self.state_file, self.snapshot())
