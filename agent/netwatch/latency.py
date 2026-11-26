"""Latency, jitter and packet loss using ICMP echo (the system ping tool)."""

from __future__ import annotations

import re
import statistics
import subprocess
from concurrent.futures import ThreadPoolExecutor


def ping_stats(host: str, count: int = 5, interval: float = 0.2, timeout: float = 1.0) -> dict:
    """Return rtt_min/avg/max, jitter (mean deviation between consecutive RTTs) and loss %."""
    try:
        out = subprocess.run(
            ["ping", "-n", "-c", str(count), "-i", str(interval), "-W", str(int(max(1, timeout))), host],
            capture_output=True,
            text=True,
            timeout=count * (interval + timeout) + 5,
        ).stdout
    except (OSError, subprocess.SubprocessError):
        out = ""
    rtts = [float(x) for x in re.findall(r"time[=<]([\d.]+) ?ms", out)]
    m = re.search(r"(\d+) packets transmitted, (\d+) (?:packets )?received", out)
    sent = int(m.group(1)) if m else count
    recv = int(m.group(2)) if m else len(rtts)
    loss = round(100.0 * (sent - recv) / sent, 1) if sent else 100.0
    if not rtts:
        return {"rtt_min": None, "rtt_avg": None, "rtt_max": None, "jitter": None, "loss": 100.0 if loss == 0 else loss}
    jitter = statistics.mean(abs(a - b) for a, b in zip(rtts[1:], rtts[:-1])) if len(rtts) > 1 else 0.0
    return {
        "rtt_min": round(min(rtts), 2),
        "rtt_avg": round(statistics.mean(rtts), 2),
        "rtt_max": round(max(rtts), 2),
        "jitter": round(jitter, 2),
        "loss": loss,
    }


def measure_many(targets: dict[str, str], count: int = 3) -> list[dict]:
    """targets: label -> host. Pings all in parallel."""
    items = list(targets.items())
    with ThreadPoolExecutor(max_workers=min(64, max(1, len(items)))) as ex:
        results = list(ex.map(lambda kv: ping_stats(kv[1], count=count), items))
    return [{"target": label, "ip": host, **r} for (label, host), r in zip(items, results)]
