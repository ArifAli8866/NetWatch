"""Unit tests for cross-platform diagnostic tools and host validation."""

import subprocess
import unittest
from unittest.mock import patch

from netwatch import tools


class ToolsTests(unittest.TestCase):
    def test_check_host_rejects_invalid_and_option_inputs(self):
        for bad in ("", "-c", "--help", "bad host", "a;ls"):
            with self.subTest(host=bad):
                with self.assertRaises(ValueError):
                    tools._check_host(bad)
        self.assertEqual(tools._check_host("8.8.8.8"), "8.8.8.8")
        self.assertEqual(tools._check_host("example.com"), "example.com")

    def test_ping_uses_platform_args(self):
        completed = subprocess.CompletedProcess(["ping"], 0, stdout="Reply from 8.8.8.8", stderr="")
        with (
            patch.object(tools.plat, "ping_args", return_value=["ping", "-n", "4", "-w", "2000", "8.8.8.8"]) as args_fn,
            patch.object(tools.subprocess, "run", return_value=completed) as run_fn,
        ):
            out = tools.ping("8.8.8.8")
        args_fn.assert_called_once_with("8.8.8.8", count=4, timeout=2.0)
        run_fn.assert_called_once()
        self.assertEqual(out, {"output": "Reply from 8.8.8.8"})

    def test_traceroute_uses_tracert_on_windows_and_errors_when_missing(self):
        completed = subprocess.CompletedProcess(["tracert"], 0, stdout="Tracing route...", stderr="")
        with (
            patch.object(tools.plat, "IS_WINDOWS", True),
            patch.object(tools.subprocess, "run", return_value=completed) as run_fn,
        ):
            out = tools.traceroute("example.com")
        self.assertEqual(run_fn.call_args.args[0], ["tracert", "-d", "-w", "2000", "-h", "20", "example.com"])
        self.assertEqual(out, {"output": "Tracing route..."})

        with (
            patch.object(tools.plat, "IS_WINDOWS", False),
            patch.object(tools.shutil, "which", return_value=None),
        ):
            with self.assertRaises(RuntimeError):
                tools.traceroute("example.com")
