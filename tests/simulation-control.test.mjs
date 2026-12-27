// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import config from "../public/simulation/open-duck-v2/manifest.json" with { type: "json" };
import { MotorController } from "../src/simulation/motorController.ts";
import { applyCommand, describeRunState } from "../src/simulation/runState.ts";

const dt = config.timestep * config.decimation;
const maxDelta = config.maxMotorVelocity * dt;
const noInference = () => assert.fail("manual controllers must not run the walking model");
const yaw = config.jointNames.indexOf("head_yaw");
const knee = config.jointNames.indexOf("left_knee");

test("pose edits retain the entry pose, clamp targets and take priority over gaze", async () => {
  const measured = [...config.defaultTargets];
  const motors = new MotorController(config, () => measured.slice());
  motors.gaze.setTarget({ yaw_deg: 60, pitch_deg: 20 });
  motors.setPoseOverrides({
    head_yaw: 0,
    left_antenna: 180,
    left_knee: -200,
    right_knee: NaN,
    unknown: 10,
    constructor: 5,
  });
  await motors.advance(dt, noInference);
  const first = motors.snapshot();
  assert.equal(first.controller, "pose");
  assert.equal(first.motion, null);
  assert.deepEqual(first.poseOverrides, { head_yaw: 0, left_antenna: 90, left_knee: -90 });
  assert.equal(first.joints[yaw].target_deg, 0);
  assert.equal(first.joints.find((j) => j.name === "left_antenna").angle_deg, 90);
  assert.ok(Math.abs(motors.policy.targets[knee] - (measured[knee] - maxDelta)) < 1e-12);

  measured[knee] = -0.5;
  motors.setPoseOverrides({});
  await motors.advance(2 * dt, noInference);
  assert.equal(motors.policy.targets[knee], config.defaultTargets[knee]);
  assert.ok(motors.policy.targets[yaw] > 0);
  assert.equal(motors.snapshot().joints.find((j) => j.name === "left_antenna").angle_deg, 0);
  motors.setPoseOverrides(null);
  assert.equal(motors.snapshot().controller, "policy");
  assert.deepEqual([...motors.policy.targets], measured);
});

test("motion captures visual antennas and fresh movement resumes from measured joints", async () => {
  const measured = [...config.defaultTargets];
  const motors = new MotorController(config, () => measured.slice());
  motors.setPoseOverrides({ left_antenna: 32 });
  await motors.advance(dt, noInference);
  assert.equal(motors.startMotion("wave", 1), true);
  motors.setVelocity(0, 0, 0);
  motors.setPoseOverrides(null);
  await motors.advance(1, noInference);
  const motion = motors.snapshot();
  assert.equal(motion.controller, "motion");
  assert.equal(motion.motion, "wave");
  assert.equal(motion.poseOverrides, null);
  assert.equal(motion.joints.find((j) => j.name === "left_antenna").angle_deg, 32);
  await motors.advance(1.25, noInference);
  assert.equal(motors.snapshot().joints.find((j) => j.name === "left_antenna").angle_deg, 60);

  measured[knee] = 0.25;
  motors.setVelocity(1, 0, 0);
  assert.deepEqual([...motors.policy.targets], measured);
  assert.equal(motors.startMotion("bow", 2), false);
  assert.equal(motors.snapshot().controller, "policy");
  assert.equal(motors.snapshot().moving, true);
});

test("policy and gaze share one speed limit and reset clears both histories", async () => {
  const motors = new MotorController(config, () => [...config.defaultTargets]);
  motors.gaze.setTarget({ yaw_deg: 70, pitch_deg: 0 });
  const action = new Float32Array(config.jointNames.length);
  action[yaw] = 3;
  for (let tick = 1; tick <= 10; tick++) {
    const previous = motors.policy.targets[yaw];
    await motors.advance(tick * dt, async () => action);
    assert.ok(Math.abs(motors.policy.targets[yaw] - previous) <= maxDelta + 1e-12);
  }
  assert.ok(motors.policy.targets[yaw] > action[yaw] * config.actionScale);
  motors.reset();
  await motors.advance(dt, async () => action.fill(0));
  assert.deepEqual([...motors.policy.targets], config.defaultTargets);
});

test("E-stop preserves the latch through reset and release leaves physics paused", () => {
  const events = [];
  const engine = {
    setVelocity: (...args) => events.push(args),
    reset: () => events.push("reset"),
    resetOdom: () => events.push("center"),
    setLook: (target) => events.push(target),
  };
  let state = applyCommand(engine, "running", { kind: "estop", engage: true });
  for (const command of [
    { kind: "simulation_reset" },
    { kind: "simulation_pause", paused: false },
    { kind: "motion", name: "wave" },
    { kind: "pose_override", overrides: {} },
    { kind: "velocity", vx: 1, vy: 0, wz: 0 },
    { kind: "look", target: { yaw_deg: 20, pitch_deg: 0 } },
    { kind: "look", target: null },
    { kind: "reset_odom" },
  ]) {
    state = applyCommand(engine, state, command);
    assert.equal(state, "estop");
  }
  assert.deepEqual(events, [[0, 0, 0], "reset", null, "center"]);
  assert.equal(applyCommand(engine, state, { kind: "estop", engage: false }), "paused");
});

test("duplicate resume keeps velocity and only accepted manual commands resume a pause", () => {
  const engine = { startMotion: (name) => name === "home", setPoseOverrides() {} };
  const apply = (command) => applyCommand(engine, "paused", command);
  assert.equal(apply({ kind: "motion", name: "bow" }), "paused");
  assert.equal(apply({ kind: "motion", name: "home" }), "running");
  assert.equal(apply({ kind: "pose_override", overrides: null }), "paused");
  assert.equal(apply({ kind: "pose_override", overrides: {} }), "running");
  assert.equal(
    applyCommand(engine, "running", { kind: "simulation_pause", paused: false }),
    "running",
  );
});

test("pose release and motion blocking agree even for small normalized velocities", () => {
  const motors = new MotorController(config, () => [...config.defaultTargets]);
  motors.setPoseOverrides({ head_yaw: 20 });
  assert.equal(motors.setVelocity(0.0005, -0.001, NaN), false);
  assert.equal(motors.snapshot().controller, "pose");
  assert.equal(motors.snapshot().moving, false);
  assert.equal(motors.setVelocity(0.004, 0, 0), true);
  assert.equal(motors.snapshot().moving, true);
  assert.equal(motors.startMotion("bow", 0), false);
  motors.setVelocity(0.001, 0, 0);
  assert.equal(motors.startMotion("bow", 0), true);
});

test("only the running clock reports movement and E-stop stays distinguishable from pause", () => {
  for (const moving of [true, false]) {
    assert.deepEqual(describeRunState("estop", moving), { state: "paused", mode: "estop" });
    assert.deepEqual(describeRunState("paused", moving), { state: "paused", mode: "idle" });
    assert.deepEqual(describeRunState("running", moving), {
      state: "running",
      mode: moving ? "walking" : "standing",
    });
  }
});
