# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0
"""Bake compact animation curves from the official walking simulation.

This is an offline development tool. The resulting JSON contains only numbers;
Animation mode needs neither MuJoCo nor ONNX Runtime. Run with the same isolated
Python environment as simulation-reference.py:

    python scripts/export-animation-gait.py
    npx prettier --write src/robot/data/officialGait.json tests/fixtures/animation-gait-reference.json

Actual joint positions, body pose, velocity, and contacts are sampled after each
physics/control step. Motor targets are never used as animation poses.
"""

from __future__ import annotations

import argparse
import itertools
import json
import runpy
from pathlib import Path

import mujoco
import numpy as np
import onnxruntime as ort

from gait_commands import to_policy_command, ui_to_policy_scale


ROOT = Path(__file__).resolve().parents[1]
Reference = runpy.run_path(str(Path(__file__).with_name("simulation-reference.py")))["Reference"]


def rounded(value, digits=7):
    return np.round(np.asarray(value), digits).tolist()


def body_angles(q):
    w, x, y, z = q
    roll = np.arctan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y))
    pitch = np.arcsin(np.clip(2 * (w * y - z * x), -1, 1))
    yaw = np.arctan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))
    return float(roll), float(pitch), float(yaw)


def basis(phases, harmonics):
    columns = [np.ones_like(phases)]
    for n in range(1, harmonics + 1):
        columns.extend([np.cos(n * phases), np.sin(n * phases)])
    return np.stack(columns, axis=-1)


def stats(prediction, actual):
    error = prediction - actual
    return {"rms": float(np.sqrt(np.mean(error**2))), "max": float(np.max(np.abs(error)))}


def extract(sim, command, warmup, train_cycles, holdout_cycles, harmonics):
    sim.reset()
    control_dt = sim.cfg["timestep"] * sim.cfg["decimation"]
    steps = sim.cfg["phasePeriod"]
    policy_command = to_policy_command(command, sim.cfg)
    root_id = sim.model.body(sim.cfg["rootBody"]).id
    min_height = float(sim.data.qpos[2])
    min_up = 1.0

    def step():
        nonlocal min_height, min_up
        sim.step(policy_command)
        min_height = min(min_height, float(sim.data.qpos[2]))
        min_up = min(min_up, float(sim.data.xmat[root_id][8]))
        if min_height < 0.08 or min_up < 0.5:
            raise RuntimeError(f"Command {command} fell during extraction")

    for _ in range(warmup * steps):
        step()
    count = train_cycles + holdout_cycles
    joints = np.empty((count, steps, len(sim.qpos_addr)))
    bodies = np.empty((count, steps, 3))
    velocities = np.empty((count, steps, 3))
    contacts = np.empty((count, steps, 2))
    previous_yaw = body_angles(sim.data.qpos[3:7])[2]
    for cycle in range(count):
        for _ in range(steps):
            step()
            phase = sim.phase
            joints[cycle, phase] = sim.data.qpos[sim.qpos_addr]
            roll, pitch, yaw = body_angles(sim.data.qpos[3:7])
            bodies[cycle, phase] = [sim.data.qpos[2], roll, pitch]
            world_vx, world_vy = sim.data.qvel[:2]
            velocities[cycle, phase] = [
                world_vx * np.cos(yaw) + world_vy * np.sin(yaw),
                -world_vx * np.sin(yaw) + world_vy * np.cos(yaw),
                ((yaw - previous_yaw + np.pi) % (2 * np.pi) - np.pi) / control_dt,
            ]
            contacts[cycle, phase] = sim.contacts()
            previous_yaw = yaw
    phases = np.arange(steps) * (2 * np.pi / steps)
    design = basis(phases, harmonics)
    joint_mean = np.mean(joints[:train_cycles], axis=0)
    body_mean = np.mean(bodies[:train_cycles], axis=0)
    joint_coeff = np.linalg.lstsq(design, joint_mean, rcond=None)[0].T
    body_coeff = np.linalg.lstsq(design, body_mean, rcond=None)[0].T
    joint_fit = design @ joint_coeff.T
    body_fit = design @ body_coeff.T
    contact_mean = np.mean(contacts[:train_cycles], axis=0)
    fit = {
        "jointMeanCycle": stats(joint_fit, joint_mean),
        "jointHeldout": stats(joint_fit, joints[train_cycles:]),
        "heightHeldout": stats(body_fit[:, 0], bodies[train_cycles:, :, 0]),
        "tiltHeldout": stats(body_fit[:, 1:], bodies[train_cycles:, :, 1:]),
        "contactHeldoutAccuracy": float(np.mean((contact_mean >= 0.5) == contacts[train_cycles:])),
        "velocityHeldoutMeanError": float(np.linalg.norm(
            np.mean(velocities[:train_cycles], axis=(0, 1))[:2]
            - np.mean(velocities[train_cycles:], axis=(0, 1))[:2]
        )),
        "yawRateHeldoutMeanError": float(abs(
            np.mean(velocities[:train_cycles], axis=(0, 1))[2]
            - np.mean(velocities[train_cycles:], axis=(0, 1))[2]
        )),
        "minBaseHeight": min_height,
        "minUp": min_up,
    }
    profile = {
        "command": list(command),
        "jointCoefficients": rounded(joint_coeff),
        "bodyCoefficients": rounded(body_coeff),
        "meanVelocity": rounded(np.mean(velocities[:train_cycles], axis=(0, 1))),
        "contacts": rounded(contact_mean, 4),
        "fit": {k: {n: round(v, 7) for n, v in x.items()} if isinstance(x, dict) else round(x, 7)
                for k, x in fit.items()},
    }
    fixture = {
        "command": list(command),
        "phases": rounded(phases),
        "actualJoints": rounded(joints[train_cycles]),
        "actualBody": rounded(bodies[train_cycles]),
        "actualVelocity": rounded(velocities[train_cycles]),
        "actualContacts": contacts[train_cycles].astype(bool).tolist(),
        "fittedJoints": rounded(joint_fit),
        "fittedBody": rounded(body_fit),
    }
    return profile, fixture


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "src/robot/data/officialGait.json")
    parser.add_argument("--fixture", type=Path, default=ROOT / "tests/fixtures/animation-gait-reference.json")
    parser.add_argument("--harmonics", type=int, default=5)
    parser.add_argument("--warmup-cycles", type=int, default=10)
    parser.add_argument("--train-cycles", type=int, default=8)
    parser.add_argument("--holdout-cycles", type=int, default=4)
    args = parser.parse_args()
    if not 1 <= args.harmonics <= 13:
        parser.error("--harmonics must be between 1 and 13")
    if min(args.warmup_cycles, args.train_cycles, args.holdout_cycles) < 1:
        parser.error("warmup, training, and heldout cycles must all be positive")
    sim = Reference()
    profiles = []
    fixtures = []
    failures = []
    for command in itertools.product([-1, 0, 1], repeat=3):
        try:
            profile, fixture = extract(sim, command, args.warmup_cycles, args.train_cycles,
                                       args.holdout_cycles, args.harmonics)
        except RuntimeError as error:
            failures.append({"command": command, "error": str(error)})
            print(json.dumps(failures[-1]), flush=True)
            continue
        profiles.append(profile)
        fixtures.append(fixture)
        print(json.dumps({"command": command, "fit": profile["fit"],
                          "meanVelocity": profile["meanVelocity"]}), flush=True)
    if failures:
        raise SystemExit(f"{len(failures)} commands failed; incomplete data was not exported")
    manifest = sim.cfg
    output = {
        "schemaVersion": 1,
        "jointNames": manifest["jointNames"],
        "bodyChannels": ["height", "roll", "pitch"],
        "periodSeconds": manifest["phasePeriod"] * manifest["decimation"] * manifest["timestep"],
        "phaseSamples": manifest["phasePeriod"],
        "harmonics": args.harmonics,
        "coefficientOrder": "constant, cos(phase), sin(phase), cos(2*phase), sin(2*phase), ...",
        "units": {"joints": "radian", "body": ["meter", "radian", "radian"],
                  "velocity": ["meter/second", "meter/second", "radian/second"]},
        "velocityFrame": "yaw-local x forward, y left; positive yaw counterclockwise",
        "source": {
            "policy": manifest["source"]["policy"],
            "simulation": manifest["source"]["simulation"],
            "policySha256": manifest["sha256"][manifest["modelFile"]],
            "mujocoVersion": mujoco.__version__,
            "onnxruntimeVersion": ort.__version__,
            "warmupCycles": args.warmup_cycles,
            "trainingCycles": args.train_cycles,
            "heldoutCycles": args.holdout_cycles,
            "uiToPolicyScale": ui_to_policy_scale(manifest),
            "poseSource": "actual qpos after stepping, not policy action or ctrl",
            "commandSchedule": "constant command applied immediately after reset; warmup discarded",
        },
        "profiles": profiles,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    # Compact numeric payload. No executable code or model data is included.
    args.output.write_text(json.dumps(output, separators=(",", ":")) + "\n", encoding="utf-8")
    args.fixture.parent.mkdir(parents=True, exist_ok=True)
    args.fixture.write_text(json.dumps({
        "schemaVersion": 1,
        "description": "First heldout native cycle and periodic fit, indexed by policy phase",
        "sourcePolicySha256": manifest["sha256"][manifest["modelFile"]],
        "profiles": fixtures,
    }, separators=(",", ":")) + "\n", encoding="utf-8")
    summary = {
        "profiles": len(profiles),
        "bytes": args.output.stat().st_size,
        "worstJointRmsRad": max(p["fit"]["jointHeldout"]["rms"] for p in profiles),
        "worstJointMaxRad": max(p["fit"]["jointHeldout"]["max"] for p in profiles),
        "worstHeightRmsM": max(p["fit"]["heightHeldout"]["rms"] for p in profiles),
        "worstTiltRmsRad": max(p["fit"]["tiltHeldout"]["rms"] for p in profiles),
    }
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
