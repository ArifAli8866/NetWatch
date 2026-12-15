"""The `monitor` and `status` commands.

    python -m netwatch monitor -c monitor.json
    python -m netwatch monitor -c monitor.json -i 30 --no-alert
    python -m netwatch status

Press Ctrl+C once to stop after the running checks finish, twice to quit
at once.
"""

from __future__ import annotations

import argparse
import json
import logging
import signal
import sys
import threading

from . import monitor as engine
from .monitor_config import ConfigError, load_config


def register(sub: argparse._SubParsersAction) -> None:
    """Add the monitor and status commands to the main parser."""
    mon = sub.add_parser("monitor", help="poll the devices in a config file "
                                         "and alert on outages")
    mon.add_argument("-c", "--config", default="monitor.json",
                     help="config file (default monitor.json)")
    mon.add_argument("-i", "--interval", type=float,
                     help="seconds between polls; replaces the config's "
                          "global interval (default 60)")
    mon.add_argument("--cooldown", type=float,
                     help="seconds between repeat DOWN alerts (default 300)")
    mon.add_argument("--failures", type=int,
                     help="failed polls in a row before DOWN (default 1)")
    mon.add_argument("--no-alert", action="store_true",
                     help="track state but send no alerts")
    mon.add_argument("--once", action="store_true",
                     help="poll every device one time, print the "
                          "status and exit")
    mon.add_argument("--state-file", default=engine.DEFAULT_STATE_FILE,
                     help="where the state is saved for `status`")
    mon.add_argument("-v", "--verbose", action="store_true")
    mon.set_defaults(handler=run_monitor)

    status = sub.add_parser("status", help="show the state saved by "
                                           "`monitor`")
    status.add_argument("--state-file", default=engine.DEFAULT_STATE_FILE)
    status.add_argument("--json", action="store_true",
                        help="print the raw state as JSON")
    status.set_defaults(handler=run_status)


def _say(text: str, stream=None) -> None:
    (stream or sys.stdout).write(text + "\n")


def run_monitor(args: argparse.Namespace) -> int:
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        datefmt="%H:%M:%S",
    )
    try:
        config = load_config(args.config, interval=args.interval,
                             cooldown=args.cooldown, failures=args.failures)
    except ConfigError as exc:
        _say(f"config error: {exc}", sys.stderr)
        return 2
    alert_fn = None if args.no_alert else engine.default_alert_fn()
    if args.no_alert:
        logging.getLogger("netwatch.monitor").info("alerts are disabled")
    monitor = engine.Monitor(config, alert_fn=alert_fn,
                             state_file=args.state_file)
    if args.once:
        monitor.run_once()
        _say(engine.format_status(monitor.snapshot()))
        down = any(s.status == engine.DOWN for s in monitor.states.values())
        return 2 if down else 0

    interrupted = {"seen": False}

    def on_interrupt(signum, frame):
        if monitor.stopping:
            raise KeyboardInterrupt
        interrupted["seen"] = True
        monitor.stop()

    previous = None
    if threading.current_thread() is threading.main_thread():
        previous = signal.signal(signal.SIGINT, on_interrupt)
    try:
        monitor.run()
    except KeyboardInterrupt:
        return 130
    finally:
        if previous is not None:
            signal.signal(signal.SIGINT, previous)
    if interrupted["seen"]:
        logging.getLogger("netwatch.monitor").info("stopped on interrupt")
    return 0


def run_status(args: argparse.Namespace) -> int:
    try:
        snapshot = engine.read_state_file(args.state_file)
        text = json.dumps(snapshot, indent=2) if args.json else engine.format_status(snapshot)
    except OSError:
        _say(f"no state found in '{args.state_file}'. Start the monitor "
             "first: python -m netwatch monitor", sys.stderr)
        return 2
    except (ValueError, KeyError, TypeError) as exc:
        _say(f"cannot read '{args.state_file}': {exc}", sys.stderr)
        return 2
    _say(text)
    return 0
