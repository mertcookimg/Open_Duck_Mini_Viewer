// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { enqueueCommand } from "../src/simulation/commandQueue.ts";

const velocity = (vx) => ({ kind: "velocity", vx, vy: 0, wz: 0 });
const pose = (overrides) => ({ kind: "pose_override", overrides });
const look = (yaw_deg) => ({ kind: "look", target: { yaw_deg, pitch_deg: 0 } });

function queued(...commands) {
  const queue = [];
  commands.forEach((command) => enqueueCommand(queue, command));
  return queue;
}

test("a quick key press and release cannot lose the request to leave a motion", () => {
  const commands = queued(velocity(0.5), velocity(1), velocity(0));
  assert.deepEqual(commands, [velocity(1), velocity(0)]);
  assert.ok(
    commands.some((command) => command.vx !== 0),
    "drive must reach the controller",
  );
  assert.equal(commands.at(-1).vx, 0, "the robot must also receive keyup");
});

test("disable and re-enable pose retains the boundary that captures a new entry pose", () => {
  assert.deepEqual(queued(pose(null), pose({ left_knee: 20 }), pose({ left_knee: 30 })), [
    pose(null),
    pose({ left_knee: 30 }),
  ]);
  assert.deepEqual(queued(pose({ left_knee: 20 }), pose(null)), [
    pose({ left_knee: 20 }),
    pose(null),
  ]);
});

test("drive, pose and gaze updates keep their relative order across controller changes", () => {
  const commands = [
    pose({ left_knee: 20 }),
    velocity(1),
    look(30),
    pose({ left_knee: 40 }),
    velocity(0),
  ];
  assert.deepEqual(queued(...commands), commands);
});

test("reset, motion, pause and E-stop are barriers to input replacement", () => {
  for (const barrier of [
    { kind: "simulation_reset" },
    { kind: "motion", name: "home" },
    { kind: "simulation_pause", paused: true },
    { kind: "estop", engage: true },
  ]) {
    assert.deepEqual(queued(velocity(1), barrier, velocity(0)), [
      velocity(1),
      barrier,
      velocity(0),
    ]);
    assert.deepEqual(queued(pose({}), barrier, pose(null)), [pose({}), barrier, pose(null)]);
  }
});

test("uninterrupted pointer and slider bursts remain bounded and retain the latest value", () => {
  assert.deepEqual(queued(...Array.from({ length: 1000 }, (_, i) => look(i))), [look(999)]);
  assert.deepEqual(queued(...Array.from({ length: 1000 }, (_, i) => pose({ left_knee: i }))), [
    pose({ left_knee: 999 }),
  ]);
});

test("tiny inputs coalesce with stops, preserving real movement in between", () => {
  assert.deepEqual(queued(velocity(0), velocity(0.001), velocity(0.004), velocity(0.0005)), [
    velocity(0.001),
    velocity(0.004),
    velocity(0.0005),
  ]);
});
