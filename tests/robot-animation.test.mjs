// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { Robot } from "../src/robot/Robot.ts";
import { gaitQuaternion } from "../src/robot/gaitSampler.ts";
import { Gaze } from "../src/robot/gaze.ts";
import { JOINTS } from "../src/robot/joints.ts";
import { MOTIONS, MOTION_NAMES, sampleMotion } from "../src/robot/motions.ts";

test("the motion controls cover the registry and every keyframe respects joint limits", () => {
  assert.deepEqual(MOTION_NAMES, ["stand", "home", "bow", "wave", "headbang", "dance"]);
  assert.deepEqual([...MOTION_NAMES].sort(), Object.keys(MOTIONS).sort());
  for (const name of MOTION_NAMES) {
    const motion = MOTIONS[name];
    assert.equal(motion.name, name);
    for (const { pose } of motion.keyframes) {
      for (const joint of JOINTS) {
        const value = pose[joint.name];
        assert.ok(value >= joint.min_deg && value <= joint.max_deg, name + " " + joint.name);
      }
    }
    assert.equal(sampleMotion(name, 0).weight, 0);
    assert.equal(sampleMotion(name, motion.blend_in_s / 2).weight, 0.5);
    assert.equal(sampleMotion(name, motion.blend_in_s + 1).weight, 1);
    const end = motion.loop ? motion.keyframes[0] : motion.keyframes.at(-1);
    assert.deepEqual(motion.sample(motion.duration), end.pose);
  }
});

test("Look clamps targets, splits pitch across two joints and releases invalid input", () => {
  const gaze = new Gaze();
  gaze.setTarget({ yaw_deg: -100, pitch_deg: 80 });
  const sample = gaze.advance(1 / 30);
  assert.ok(Math.abs(sample.weight - 0.18) < 1e-12);
  assert.equal(sample.angles.head_yaw, -70 * sample.weight);
  assert.equal(sample.angles.neck_pitch, 30 * sample.weight * 0.4);
  assert.equal(sample.angles.head_pitch, 30 * sample.weight * 0.6);
  gaze.setTarget({ yaw_deg: Number.NaN, pitch_deg: 0 });
  const released = gaze.advance(1 / 30);
  assert.ok(released.weight < sample.weight);
  assert.deepEqual(released.angles, sample.angles);
  gaze.reset();
  assert.equal(gaze.advance(1 / 30), null);
});

test("centering during E-stop preserves gait height, tilt and frozen joint positions", () => {
  const robot = new Robot({ nowSeconds: () => 0, random: () => 0.5 });
  robot.applyCommand({ kind: "velocity", vx: 1, vy: 0, wz: 0.7 });
  for (let i = 1; i <= 30; i++) robot.advance(i / 30);
  robot.applyCommand({ kind: "estop", engage: true });
  const before = robot.readTelemetry();
  assert.notEqual(before.odom.yaw_deg, 0);
  robot.applyCommand({ kind: "reset_odom" });
  const centered = robot.readTelemetry();
  assert.equal(centered.mode, "estop");
  assert.equal(centered.t, before.t);
  assert.deepEqual(centered.joints, before.joints);
  assert.deepEqual(centered.odom, { x_m: 0, y_m: 0, yaw_deg: 0 });
  assert.deepEqual(centered.imu, { ...before.imu, yaw_deg: 0 });
  const deg = 180 / Math.PI;
  assert.deepEqual(centered.animationPose, {
    position: [0, 0, before.animationPose.position[2]],
    quaternion: gaitQuaternion(before.imu.roll_deg / deg, before.imu.pitch_deg / deg, 0),
  });
  robot.advance(2);
  assert.equal(robot.readTelemetry(), centered);
});
