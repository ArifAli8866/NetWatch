"""Command line for the core checks.

    python -m netwatch ping 192.168.1.1
    python -m netwatch port 192.168.1.10 22
    python -m netwatch http https://example.com
    python -m netwatch dns example.com
    python -m netwatch ssl example.com
    python -m netwatch monitor -c monitor.json    # poll devices, alert
    python -m netwatch status                     # show the state

Exit code: 0 = up, 1 = warning, 2 = down or invalid input.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys

from . import checks, monitor_cli

EXIT_CODES = {"up": 0, "warning": 1, "down": 2, "error": 2}


def build_parser() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--timeout", type=float,
                        default=checks.DEFAULT_TIMEOUT,
                        help="seconds to wait per attempt (default 5)")
    common.add_argument("--retries", type=int,
                        default=checks.DEFAULT_RETRIES,
                        help="extra attempts before reporting DOWN "
                             "(default 2)")
    common.add_argument("--delay", type=float,
                        default=checks.DEFAULT_DELAY,
                        help="seconds between attempts (default 0.5)")
    common.add_argument("--json", action="store_true",
                        help="print the result as JSON")
    common.add_argument("-v", "--verbose", action="store_true",
                        help="log every failed attempt")

    parser = argparse.ArgumentParser(
        prog="netwatch", description="NetWatch core network checks"
    )
    sub = parser.add_subparsers(dest="command", required=True)

    ping = sub.add_parser("ping", parents=[common], help="ICMP ping")
    ping.add_argument("host")
    port = sub.add_parser("port", parents=[common], help="TCP port check")
    port.add_argument("host")
    port.add_argument("port")
    http = sub.add_parser("http", parents=[common], help="HTTP probe")
    http.add_argument("url")
    dns = sub.add_parser("dns", parents=[common], help="DNS lookup")
    dns.add_argument("host")
    ssl_p = sub.add_parser("ssl", parents=[common],
                           help="SSL certificate expiry")
    ssl_p.add_argument("host")
    ssl_p.add_argument("--port", default="443", help="default 443")
    ssl_p.add_argument("--warn-days", type=int, default=checks.SSL_WARN_DAYS,
                       help="warn when fewer days are left (default 14)")
    monitor_cli.register(sub)
    return parser


def format_result(result: dict) -> str:
    ms = result["response_time_ms"]
    timing = f"{ms} ms" if ms is not None else "no response"
    n = result["attempts"]
    tries = f"{n} attempt{'s' if n != 1 else ''}"
    return (f"[{result['status'].upper()}] {result['check']} "
            f"{result['target']}: {result['message']} ({timing}, {tries})")


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    handler = getattr(args, "handler", None)
    if handler:  # monitor / status
        return handler(args)
    logging.basicConfig(
        level=logging.INFO if args.verbose else logging.ERROR,
        format="%(levelname)s %(name)s: %(message)s",
    )
    options = {"timeout": args.timeout, "retries": args.retries,
               "delay": args.delay}
    if args.command == "ping":
        result = checks.check_ping(args.host, **options)
    elif args.command == "port":
        result = checks.check_port(args.host, args.port, **options)
    elif args.command == "http":
        result = checks.check_http(args.url, **options)
    elif args.command == "dns":
        result = checks.check_dns(args.host, **options)
    else:
        result = checks.check_ssl(args.host, args.port,
                                  warn_days=args.warn_days, **options)
    text = json.dumps(result, indent=2) if args.json else format_result(result)
    sys.stdout.write(text + "\n")
    return EXIT_CODES[result["status"]]


if __name__ == "__main__":
    raise SystemExit(main())
