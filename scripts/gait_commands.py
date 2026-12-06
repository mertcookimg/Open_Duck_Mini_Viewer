# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0
"""Command conversion shared by offline gait extraction and its metadata.

Keep this dependency-free so the manifest contract can be checked without
installing MuJoCo, NumPy, or ONNX Runtime.
"""

import math


def ui_to_policy_scale(manifest):
    """Match WalkingPolicy.setVelocity: UI right/clockwise are negative axes."""
    limits = manifest["commandLimits"]
    if len(limits) != 3 or any(not math.isfinite(v) or v < 0 for v in limits):
        raise ValueError("commandLimits must contain three finite nonnegative values")
    return [limit * direction for limit, direction in zip(limits, (1, -1, -1))]


def to_policy_command(command, manifest):
    """Convert normalized UI movement into the policy's seven command inputs."""
    if len(command) != 3:
        raise ValueError("UI movement must contain three values")
    bounded = [max(-1, min(1, value)) if math.isfinite(value) else 0 for value in command]
    return [value * scale for value, scale in zip(bounded, ui_to_policy_scale(manifest))] + [0] * 4
