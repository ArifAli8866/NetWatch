"""Diagnostic tools run on request from the dashboard."""

from __future__ import annotations

import ipaddress
import re
import shutil
import socket
import subprocess
import time
import urllib.request

from . import platform as plat

HOST_RE = re.compile(r"^[a-zA-Z0-9.-]{1,253}$")


def _check_host(host: str) -> str:
    if not host or not HOST_RE.match(host) or host.startswith("-"):
        raise ValueError("invalid host")
    return host


def ping(host: str) -> dict:
    host = _check_host(host)
    r = subprocess.run(plat.ping_args(host, count=4, timeout=2.0), capture_output=True, text=True, timeout=30, **plat._NO_WINDOW)
    return {"output": (r.stdout or r.stderr).strip()}


def traceroute(host: str) -> dict:
    host = _check_host(host)
    if plat.IS_WINDOWS:
        cmd = ["tracert", "-d", "-w", "2000", "-h", "20", host]
    elif shutil.which("traceroute"):
        cmd = ["traceroute", "-n", "-w", "2", "-q", "1", "-m", "20", host]
    elif shutil.which("tracepath"):
        cmd = ["tracepath", "-n", "-m", "20", host]
    else:
        raise RuntimeError("neither traceroute nor tracepath is installed")
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=130, **plat._NO_WINDOW)
    return {"output": (r.stdout or r.stderr).strip()}


def _resolver() -> str:
    try:
        with open("/etc/resolv.conf") as f:
            for line in f:
                parts = line.split()
                if len(parts) >= 2 and parts[0] == "nameserver":
                    try:
                        if ipaddress.ip_address(parts[1]).version == 4:
                            return parts[1]
                    except ValueError:
                        continue
    except OSError:
        pass
    return "8.8.8.8"


def dns_lookup(name: str, record: str = "A", server: str | None = None) -> dict:
    """Build a DNS query with Scapy and send it over a plain UDP socket (port 53)."""
    from scapy.layers.dns import DNS, DNSQR

    name = _check_host(name)
    record = record.upper() if record.upper() in {"A", "AAAA", "MX", "NS", "TXT", "CNAME", "PTR", "SOA"} else "A"
    if record == "PTR" and re.fullmatch(r"(\d{1,3}\.){3}\d{1,3}", name):
        name = ".".join(reversed(name.split("."))) + ".in-addr.arpa"
    server = server or _resolver()
    query = DNS(id=int(time.time()) & 0xFFFF, rd=1, qd=DNSQR(qname=name, qtype=record))
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.settimeout(4)
    t0 = time.perf_counter()
    try:
        sock.sendto(bytes(query), (server, 53))
        data, _ = sock.recvfrom(4096)
    finally:
        sock.close()
    ms = (time.perf_counter() - t0) * 1000
    resp = DNS(data)
    rcode = {0: "NOERROR", 1: "FORMERR", 2: "SERVFAIL", 3: "NXDOMAIN", 5: "REFUSED"}.get(resp.rcode, str(resp.rcode))
    lines = [f";; server {server}  status {rcode}  time {ms:.1f} ms", f";; QUESTION: {name} IN {record}", ""]
    for i in range(resp.ancount or 0):
        try:
            rr = resp.an[i]
        except IndexError:
            break
        def txt(v):
            if isinstance(v, bytes):
                return v.decode(errors="replace")
            if isinstance(v, list):
                return " ".join(txt(x) for x in v)
            return str(v)

        if hasattr(rr, "exchange") and rr.getfieldval("exchange") is not None:
            rdata = f"{rr.preference} {txt(rr.exchange)}"
        elif "mname" in rr.fields:
            rdata = f"{txt(rr.mname)} {txt(rr.rname)} {rr.serial}"
        else:
            rdata = txt(rr.getfieldval("rdata")) if "rdata" in rr.fields else rr.summary()
        rrname = rr.rrname.decode(errors="replace") if isinstance(rr.rrname, bytes) else rr.rrname
        type_name = {1: "A", 2: "NS", 5: "CNAME", 6: "SOA", 12: "PTR", 15: "MX", 16: "TXT", 28: "AAAA"}.get(rr.type, str(rr.type))
        lines.append(f"{rrname:<40} {rr.ttl:>6}  IN {type_name:<6} {rdata}")
    if not resp.ancount:
        lines.append("(no answers)")
    return {"output": "\n".join(lines)}


def speedtest(down_bytes: int = 20_000_000, up_bytes: int = 5_000_000) -> dict:
    """Download/upload test against Cloudflare's public speed-test endpoints."""
    base = "https://speed.cloudflare.com"
    ua = {"User-Agent": "netwatch-agent/1.0"}
    # latency: median of a few tiny requests
    lat = []
    for _ in range(4):
        t0 = time.perf_counter()
        with urllib.request.urlopen(urllib.request.Request(f"{base}/__down?bytes=0", headers=ua), timeout=10) as r:
            r.read()
        lat.append((time.perf_counter() - t0) * 1000)
    t0 = time.perf_counter()
    with urllib.request.urlopen(urllib.request.Request(f"{base}/__down?bytes={down_bytes}", headers=ua), timeout=60) as r:
        got = 0
        while chunk := r.read(65536):
            got += len(chunk)
    down_s = time.perf_counter() - t0
    payload = b"0" * up_bytes
    t0 = time.perf_counter()
    with urllib.request.urlopen(urllib.request.Request(f"{base}/__up", data=payload, headers=ua, method="POST"), timeout=60) as r:
        r.read()
    up_s = time.perf_counter() - t0
    return {
        "download_mbps": round(got * 8 / down_s / 1e6, 1),
        "upload_mbps": round(up_bytes * 8 / up_s / 1e6, 1),
        "ping_ms": round(sorted(lat)[len(lat) // 2], 1),
        "server": "speed.cloudflare.com",
    }
