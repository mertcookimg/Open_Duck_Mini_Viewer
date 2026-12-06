// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { Robot } from "../src/robot/Robot.ts";

function animation() {
  let now = 0;
  let randomCalls = 0;
  const robot = new Robot({
    nowSeconds: () => now,
    random: () => {
      randomCalls++;
      return 0.5;
    },
  });
  return {
    robot,
    randomCalls: () => randomCalls,
    setTime: (seconds) => {
      now = seconds;
    },
    tick: (seconds) => {
      now = seconds;
      robot.advance();
      return robot.readTelemetry();
    },
  };
}

function angle(frame, name) {
  return frame.joints.find((joint) => joint.name === name).angle_deg;
}

function close(actual, expected, tolerance = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected}`);
}

test("reading Animation telemetry never advances the clock, gaze, battery or random samples", () => {
  const subject = animation();
  subject.robot.applyCommand({ kind: "look", target: { yaw_deg: 60, pitch_deg: 20 } });
  const before = subject.robot.readTelemetry();
  const values = structuredClone(before);
  const samples = subject.randomCalls();
  subject.setTime(10);
  for (let i = 0; i < 1_000; i++) assert.equal(subject.robot.readTelemetry(), before);
  assert.deepEqual(before, values);
  assert.equal(subject.randomCalls(), samples);
  assert.equal(before.t, 0);
  assert.equal(before.battery.percent, 92);
  assert.equal(angle(before, "head_yaw"), 0);

  const advanced = subject.tick(10);
  assert.equal(advanced.t, 10);
  assert.ok(angle(advanced, "head_yaw") > 0);
  assert.ok(advanced.battery.percent < before.battery.percent);
  assert.ok(subject.randomCalls() > samples);
  // A duplicate timestamp is also a no-op, not another animation sample.
  subject.robot.advance(10);
  assert.equal(subject.robot.readTelemetry(), advanced);
});

test("gaze and demo battery depend on elapsed time, not 30 Hz versus 120 Hz sampling", () => {
  const frames = [30, 120].map((frequency) => {
    const subject = animation();
    subject.robot.applyCommand({ kind: "look", target: { yaw_deg: 60, pitch_deg: 20 } });
    for (let step = 1; step <= frequency; step++) subject.tick(step / frequency);
    const looking = subject.robot.readTelemetry();
    subject.robot.applyCommand({ kind: "look", target: null });
    for (let step = 1; step <= frequency; step++) subject.tick(1 + step / frequency);
    return { looking, released: subject.robot.readTelemetry() };
  });
  for (const stage of ["looking", "released"]) {
    const [slow, fast] = frames.map((frame) => frame[stage]);
    close(slow.battery.percent, fast.battery.percent);
    close(slow.t, fast.t);
    for (const joint of slow.joints) close(joint.angle_deg, angle(fast, joint.name));
  }
  close(frames[0].released.battery.percent, 91.9);
});

test("movement commands publish mode immediately and only explicit ticks advance the gait", () => {
  const subject = animation();
  const initial = subject.robot.readTelemetry();
  subject.robot.applyCommand({ kind: "velocity", vx: 1, vy: 0, wz: 0 });
  const commanded = subject.robot.readTelemetry();
  assert.equal(commanded.mode, "walking");
  assert.equal(commanded.t, initial.t);
  assert.deepEqual(commanded.joints, initial.joints);
  for (let step = 1; step <= 30; step++) subject.tick(step / 30);
  const walking = subject.robot.readTelemetry();
  assert.ok(walking.odom.x_m > 0);
  assert.ok(walking.animationPose);

  subject.robot.applyCommand({ kind: "velocity", vx: 0, vy: 0, wz: 0 });
  assert.equal(subject.robot.readTelemetry().mode, "standing");
  for (let step = 1; step <= 30; step++) subject.tick(1 + step / 30);
  const stopped = subject.robot.readTelemetry();
  assert.deepEqual(stopped.odom, walking.odom);
  assert.equal(stopped.animationPose, undefined);
  assert.ok(stopped.joints.every((joint) => Number.isFinite(joint.angle_deg)));
});

test("E-stop freezes cached poses and battery, then resumes without integrating stopped time", () => {
  const subject = animation();
  subject.robot.applyCommand({ kind: "motion", name: "headbang" });
  for (let step = 1; step <= 15; step++) subject.tick(step / 30);
  subject.robot.applyCommand({ kind: "estop", engage: true });
  const frozen = subject.robot.readTelemetry();
  assert.equal(frozen.mode, "estop");
  assert.equal(frozen.motion, null);
  subject.robot.applyCommand({ kind: "motion", name: "stand" });
  for (let step = 1; step <= 10; step++) {
    subject.tick(step * 100);
    assert.equal(subject.robot.readTelemetry(), frozen);
  }
  subject.robot.applyCommand({ kind: "estop", engage: false });
  assert.equal(subject.robot.readTelemetry().mode, "idle");
  assert.deepEqual(subject.robot.readTelemetry().joints, frozen.joints);
  const resumed = subject.tick(1_000 + 1 / 30);
  close(resumed.battery.percent, frozen.battery.percent - 0.05 / 30);
  assert.deepEqual(resumed.odom, frozen.odom);
  assert.equal(resumed.motion, null);
});

test("motion blending follows the explicit clock and invalid clock values do not change state", () => {
  const subject = animation();
  subject.robot.applyCommand({ kind: "motion", name: "stand" });
  assert.equal(subject.robot.readTelemetry().motion, "stand");
  for (let step = 1; step <= 30; step++) subject.tick(step / 30);
  const standing = subject.robot.readTelemetry();
  close(angle(standing, "left_knee"), 0);
  for (const now of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    subject.robot.advance(now);
    assert.equal(subject.robot.readTelemetry(), standing);
  }
  subject.robot.applyCommand({ kind: "reset_odom" });
  assert.deepEqual(subject.robot.readTelemetry().odom, { x_m: 0, y_m: 0, yaw_deg: 0 });
  assert.equal(subject.robot.readTelemetry().t, standing.t);
});
