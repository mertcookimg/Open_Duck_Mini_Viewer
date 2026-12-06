# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0
"""Offline exporter contract tests; only Python's standard library is needed."""

import importlib.util
import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("gait_commands", ROOT / "scripts/gait_commands.py")
commands = importlib.util.module_from_spec(spec)
spec.loader.exec_module(commands)


class GaitCommandTests(unittest.TestCase):
    def test_current_manifest_matches_recorded_metadata(self):
        manifest = json.loads((ROOT / "public/simulation/open-duck-v2/manifest.json").read_text())
        recording = json.loads((ROOT / "src/robot/data/officialGait.json").read_text())
        self.assertEqual(commands.ui_to_policy_scale(manifest), recording["source"]["uiToPolicyScale"])

    def test_changed_limits_drive_both_commands_and_metadata(self):
        manifest = {"commandLimits": [0.4, 0.3, 2]}
        self.assertEqual(commands.ui_to_policy_scale(manifest), [0.4, -0.3, -2])
        self.assertEqual(commands.to_policy_command([1, -0.5, 0.25], manifest), [0.4, 0.15, -0.5, 0, 0, 0, 0])

    def test_inputs_are_bounded_like_the_browser_controller(self):
        manifest = {"commandLimits": [0.4, 0.3, 2]}
        self.assertEqual(commands.to_policy_command([2, -2, float("nan")], manifest), [0.4, 0.3, 0, 0, 0, 0, 0])
        for limits in ([1, 2], [1, -2, 3], [1, 2, float("inf")]):
            with self.assertRaises(ValueError):
                commands.ui_to_policy_scale({"commandLimits": limits})


if __name__ == "__main__":
    unittest.main()
