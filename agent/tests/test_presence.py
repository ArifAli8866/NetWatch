"""PresenceTracker: a device goes offline only after missing 2 sweeps in a row."""

import unittest

from netwatch.presence import PresenceTracker

PHONE_MAC = "aa:bb:cc:00:00:01"
LAPTOP_MAC = "aa:bb:cc:00:00:02"


class PresenceTrackerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.t = PresenceTracker(grace_sweeps=2)

    def test_seen_device_is_online(self) -> None:
        self.assertEqual(self.t.update({"192.168.1.10": PHONE_MAC}), {"192.168.1.10": PHONE_MAC})

    def test_missed_once_still_online_missed_twice_offline(self) -> None:
        self.t.update({"192.168.1.10": PHONE_MAC})
        # sweep 2: phone did not answer, but one miss is within the grace period
        self.assertEqual(self.t.update({}), {"192.168.1.10": PHONE_MAC})
        self.assertTrue(self.t.is_held(PHONE_MAC))
        # sweep 3: second miss in a row, now it is offline
        self.assertEqual(self.t.update({}), {})
        self.assertFalse(self.t.is_held(PHONE_MAC))
        # and it stays offline
        self.assertEqual(self.t.update({}), {})

    def test_reappearing_resets_the_counter(self) -> None:
        self.t.update({"192.168.1.10": PHONE_MAC})
        self.t.update({})  # miss 1
        self.t.update({"192.168.1.10": PHONE_MAC})  # back: counter reset to 0
        self.assertFalse(self.t.is_held(PHONE_MAC))
        # one miss again must NOT make it offline (it would if the counter kept counting)
        self.assertEqual(self.t.update({}), {"192.168.1.10": PHONE_MAC})

    def test_ip_change_keeps_same_device(self) -> None:
        self.t.update({"192.168.1.10": PHONE_MAC})
        # DHCP gave the phone a new IP: one device, no ghost left at the old IP
        self.assertEqual(self.t.update({"192.168.1.55": PHONE_MAC}), {"192.168.1.55": PHONE_MAC})
        # if it then misses a sweep, it is held at its NEW IP
        self.assertEqual(self.t.update({}), {"192.168.1.55": PHONE_MAC})

    def test_mac_case_does_not_matter(self) -> None:
        self.t.update({"192.168.1.10": PHONE_MAC.upper()})
        self.t.update({"192.168.1.10": PHONE_MAC})  # same card, seen again
        self.assertEqual(self.t.update({}), {"192.168.1.10": PHONE_MAC})

    def test_other_devices_unaffected(self) -> None:
        self.t.update({"192.168.1.10": PHONE_MAC, "192.168.1.20": LAPTOP_MAC})
        out = self.t.update({"192.168.1.20": LAPTOP_MAC})
        self.assertEqual(out, {"192.168.1.10": PHONE_MAC, "192.168.1.20": LAPTOP_MAC})
        out = self.t.update({"192.168.1.20": LAPTOP_MAC})
        self.assertEqual(out, {"192.168.1.20": LAPTOP_MAC})

    def test_held_device_never_overrides_a_real_device_at_that_ip(self) -> None:
        self.t.update({"192.168.1.10": PHONE_MAC})
        # phone missed; laptop now answers at the phone's old IP
        out = self.t.update({"192.168.1.10": LAPTOP_MAC})
        self.assertEqual(out, {"192.168.1.10": LAPTOP_MAC})

    def test_grace_one_is_old_behaviour(self) -> None:
        t = PresenceTracker(grace_sweeps=1)
        t.update({"192.168.1.10": PHONE_MAC})
        self.assertEqual(t.update({}), {})

    def test_grace_must_be_positive(self) -> None:
        with self.assertRaises(ValueError):
            PresenceTracker(grace_sweeps=0)

    def test_update_records_keeps_last_record_for_held_device(self) -> None:
        phone = {"ip": "192.168.1.10", "mac": PHONE_MAC, "hostname": "phone", "up": True}
        laptop = {"ip": "192.168.1.20", "mac": LAPTOP_MAC, "hostname": "laptop", "up": True}
        self.t.update_records([phone, laptop])
        self.assertEqual(self.t.update_records([laptop]), [laptop, phone])
        self.assertEqual(self.t.update_records([laptop]), [laptop])


if __name__ == "__main__":
    unittest.main()
