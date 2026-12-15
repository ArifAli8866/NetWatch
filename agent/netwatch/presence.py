"""Smooth out devices that miss a single sweep.

Phones and laptops on Wi-Fi often sleep their radio to save power, so they can
miss one ARP/ping sweep even though they are still connected. Reporting them
offline for that one sweep makes them "flap" online/offline and spoils the
uptime charts.

PresenceTracker keeps a device online until it has missed ``grace_sweeps``
sweeps in a row. Devices are tracked by MAC address, not IP, because the MAC
identifies the network card while the IP can change (for example when DHCP
gives the phone a new address).
"""

from __future__ import annotations


class PresenceTracker:
    """Remembers which devices were seen recently and how many sweeps they missed."""

    def __init__(self, grace_sweeps: int = 2):
        """grace_sweeps: number of missed sweeps in a row before a device is offline.

        1 means "offline as soon as it misses a sweep" (the old behaviour).
        """
        if grace_sweeps < 1:
            raise ValueError("grace_sweeps must be at least 1")
        self.grace_sweeps = grace_sweeps
        self._misses: dict[str, int] = {}  # mac -> sweeps missed in a row
        self._ips: dict[str, set[str]] = {}  # mac -> IPs it had when last seen
        self._mac_as_reported: dict[str, str] = {}  # mac -> MAC as discovery wrote it
        self._records: dict[str, dict] = {}  # ip -> last device record (update_records)

    def update(self, found: dict[str, str]) -> dict[str, str]:
        """found: ip -> mac from this sweep. Returns ip -> mac of devices to report
        as online: everything found now, plus devices missed fewer than grace_sweeps times."""
        found = {ip: mac for ip, mac in found.items() if mac}

        # 1. Devices seen in this sweep: reset their miss counter, remember their IPs.
        #    MACs are compared in lower case ("AA:BB" and "aa:bb" are the same card).
        seen_now: dict[str, set[str]] = {}
        for ip, mac in found.items():
            seen_now.setdefault(mac.lower(), set()).add(ip)
            self._mac_as_reported[mac.lower()] = mac
        for mac, ips in seen_now.items():
            self._misses[mac] = 0
            self._ips[mac] = ips  # replaces old IPs, so an IP change does not leave a ghost

        # 2. Devices not seen: count one more miss; forget them once they are offline.
        for mac in list(self._misses):
            if mac in seen_now:
                continue
            self._misses[mac] += 1
            if self._misses[mac] >= self.grace_sweeps:
                del self._misses[mac]
                del self._ips[mac]
                del self._mac_as_reported[mac]

        # 3. Report: everything found now, plus missed devices still within the grace period.
        online = dict(found)
        for mac, ips in self._ips.items():
            if mac in seen_now:
                continue
            for ip in ips:
                online.setdefault(ip, self._mac_as_reported[mac])  # never override a device really seen at that IP
        return online

    def is_held(self, mac: str) -> bool:
        """True if the device was missed but is still reported online (grace period)."""
        return self._misses.get(mac.lower(), 0) > 0

    def update_records(self, records: list[dict]) -> list[dict]:
        """Same as update(), for sweeps that return device dicts with "ip" and "mac"
        (the simulator). Held devices are reported with their last known record."""
        for r in records:
            self._records[r["ip"]] = r
        online = self.update({r["ip"]: r["mac"] for r in records})
        self._records = {ip: rec for ip, rec in self._records.items() if ip in online}
        return [self._records[ip] for ip in online if ip in self._records]
