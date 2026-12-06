# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0
"""Headless native reference for the browser's pinned Open Duck policy.

Install into a separate environment:
    python -m pip install mujoco==3.10.0 onnxruntime==1.31.1 numpy
Run from the repository root:
    python scripts/simulation-reference.py
    python scripts/simulation-reference.py --fixture tests/fixtures/duck-policy.json

The observation and action pipeline follows the pinned upstream mujoco_infer.py;
source revisions and settings live in the asset manifest. No robot hardware is used.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import mujoco
import numpy as np
import onnxruntime as ort


ASSETS = Path(__file__).resolve().parents[1] / "public/simulation/open-duck-v2"


class Reference:
    def __init__(self, assets: Path = ASSETS):
        self.cfg = json.loads((assets / "manifest.json").read_text(encoding="utf-8"))
        self.model = mujoco.MjModel.from_xml_path(str(assets / self.cfg["sceneFile"]))
        self.model.opt.timestep = self.cfg["timestep"]
        self.data = mujoco.MjData(self.model)
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(
            str(assets / self.cfg["modelFile"]), options, providers=["CPUExecutionProvider"]
        )
        self.qpos_addr = [int(self.model.joint(n).qposadr[0]) for n in self.cfg["jointNames"]]
        self.qvel_addr = [int(self.model.joint(n).dofadr[0]) for n in self.cfg["jointNames"]]
        self.foot_ids = [self.model.body(n).id for n in self.cfg["footBodies"]]
        self.floor_id = self.model.body(self.cfg["floorBody"]).id
        self.defaults = np.array(self.cfg["defaultTargets"], dtype=np.float64)
        assert self.session.get_inputs()[0].shape == [1, self.cfg["observationSize"]]
        assert self.session.get_outputs()[0].shape == [1, len(self.defaults)]
        self.reset()

    def reset(self):
        mujoco.mj_resetDataKeyframe(self.model, self.data, self.model.key("home").id)
        mujoco.mj_forward(self.model, self.data)
        self.targets = self.defaults.copy()
        self.last_actions = [np.zeros(len(self.defaults)) for _ in range(3)]
        self.phase = 0

    def contacts(self):
        result = [False, False]
        for contact in self.data.contact:
            a, b = self.model.geom_bodyid[[contact.geom1, contact.geom2]]
            for i, foot in enumerate(self.foot_ids):
                if (a == foot and b == self.floor_id) or (b == foot and a == self.floor_id):
                    result[i] = True
        return result

    def sensor(self, name):
        sensor = self.model.sensor(name)
        addr = int(sensor.adr[0])
        size = int(sensor.dim[0])
        return self.data.sensordata[addr : addr + size].copy()

    def observe(self, commands):
        angle = self.phase / self.cfg["phasePeriod"] * 2 * np.pi
        return np.concatenate(
            [
                self.sensor(self.cfg["gyroSensor"]),
                self.sensor(self.cfg["accelerometerSensor"]) + self.cfg["accelerometerBias"],
                commands,
                self.data.qpos[self.qpos_addr] - self.defaults,
                self.data.qvel[self.qvel_addr] * self.cfg["jointVelocityScale"],
                *self.last_actions,
                self.targets,
                self.contacts(),
                [np.cos(angle), np.sin(angle)],
            ]
        ).astype(np.float32)

    def step(self, commands, capture=False):
        for _ in range(self.cfg["decimation"]):
            mujoco.mj_step(self.model, self.data)
        self.phase = (self.phase + 1) % self.cfg["phasePeriod"]
        obs = self.observe(commands)
        action = self.session.run(None, {self.cfg["inputName"]: obs[None, :]})[0][0]
        previous_actions = [a.copy() for a in self.last_actions]
        previous_targets = self.targets.copy()
        self.last_actions = [action.copy(), *self.last_actions[:2]]
        max_delta = self.cfg["maxMotorVelocity"] * self.cfg["timestep"] * self.cfg["decimation"]
        self.targets = np.clip(
            self.defaults + action * self.cfg["actionScale"],
            previous_targets - max_delta,
            previous_targets + max_delta,
        )
        self.data.ctrl[:] = self.targets
        if not np.isfinite(self.data.qpos).all() or not np.isfinite(action).all():
            raise RuntimeError("Non-finite simulation state or policy output")
        if capture:
            return {
                "time": float(self.data.time),
                "phase": self.phase,
                "commands": list(commands),
                "qpos": self.data.qpos.tolist(),
                "qvel": self.data.qvel.tolist(),
                "gyro": self.sensor(self.cfg["gyroSensor"]).tolist(),
                "accelerometer": self.sensor(self.cfg["accelerometerSensor"]).tolist(),
                "contacts": self.contacts(),
                "previousActions": [a.tolist() for a in previous_actions],
                "previousTargets": previous_targets.tolist(),
                "observation": obs.tolist(),
                "action": action.tolist(),
                "targets": self.targets.tolist(),
            }
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--assets", type=Path, default=ASSETS)
    parser.add_argument("--fixture", type=Path)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--duration", type=float, default=20.0)
    args = parser.parse_args()
    sim = Reference(args.assets)
    period = sim.cfg["timestep"] * sim.cfg["decimation"]
    samples = []
    phases = [
        ("zero", [0, 0, 0, 0, 0, 0, 0]),
        ("forward", [0.1, 0, 0, 0, 0, 0, 0]),
        ("turn", [0.05, 0, 0.4, 0, 0, 0, 0]),
        ("stop", [0, 0, 0, 0, 0, 0, 0]),
    ]
    summaries = []
    for name, commands in phases:
        start = sim.data.qpos[:3].copy()
        min_z = float(start[2])
        min_up = 1.0
        root_id = sim.model.body(sim.cfg["rootBody"]).id
        rotation = sim.data.xmat[root_id]
        previous_yaw = float(np.arctan2(rotation[3], rotation[0]))
        start_yaw = previous_yaw
        yaw_change = 0.0
        for i in range(round(args.duration / len(phases) / period)):
            capture = i in [0, 1, 2, 9, 49]
            sample = sim.step(commands, capture=capture)
            if sample is not None:
                samples.append({"stage": name, **sample})
            min_z = min(min_z, float(sim.data.qpos[2]))
            rotation = sim.data.xmat[root_id]
            min_up = min(min_up, float(rotation[8]))
            yaw = float(np.arctan2(rotation[3], rotation[0]))
            yaw_change += (yaw - previous_yaw + np.pi) % (2 * np.pi) - np.pi
            previous_yaw = yaw
        displacement = sim.data.qpos[:3] - start
        summaries.append(
            {
                "stage": name,
                "start": start.tolist(),
                "end": sim.data.qpos[:3].tolist(),
                "minBaseHeight": min_z,
                "minUp": min_up,
                "upright": min_z > 0.08 and min_up > 0.5,
                "forwardDisplacement": float(
                    displacement[0] * np.cos(start_yaw) + displacement[1] * np.sin(start_yaw)
                ),
                "yawChange": float(yaw_change),
            }
        )
    report = {
        "mujocoVersion": mujoco.__version__,
        "onnxruntimeVersion": ort.__version__,
        "input": {"name": sim.session.get_inputs()[0].name, "shape": sim.session.get_inputs()[0].shape},
        "output": {"name": sim.session.get_outputs()[0].name, "shape": sim.session.get_outputs()[0].shape},
        "duration": args.duration,
        "stages": summaries,
    }
    print(json.dumps(report, indent=2))
    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    if args.fixture:
        args.fixture.parent.mkdir(parents=True, exist_ok=True)
        fixture = {"schemaVersion": 1, "report": report, "samples": samples}
        args.fixture.write_text(json.dumps(fixture, indent=2) + "\n", encoding="utf-8")
    if not all(stage["upright"] for stage in summaries):
        raise SystemExit("Reference lost upright posture; inspect model/policy compatibility.")
    if summaries[1]["forwardDisplacement"] < 0.01:
        raise SystemExit("Forward command did not produce forward movement.")
    if summaries[2]["yawChange"] < 0.1:
        raise SystemExit("Turn command did not produce the expected yaw change.")


if __name__ == "__main__":
    main()
