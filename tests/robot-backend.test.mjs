// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { fetchJointConfigs, JOINTS, robot, sendCommand } from "../src/robot/index.ts";
import { SimulationRobot } from "../src/simulation/SimulationRobot.ts";

test("replaced workers cannot report late failures for the active backend", async (t) => {
  const starts = [];
  t.mock.method(SimulationRobot.prototype, "initialize", () => {
    const startup = Promise.withResolvers();
    starts.push(startup);
    return startup.promise;
  });
  const dispose = t.mock.method(SimulationRobot.prototype, "dispose", () => {});
  t.after(() => robot.setBackend("animation"));

  const first = robot.setBackend("physics");
  await robot.setBackend("physics");
  assert.equal(starts.length, 1);
  await robot.setBackend("animation");
  assert.equal(dispose.mock.callCount(), 1);
  const second = robot.setBackend("physics");
  starts[0].reject(new Error("superseded"));
  await first;
  assert.equal(robot.getBackend(), "physics");
  assert.equal(robot.getControlState().simulation.state, "loading");
  starts[1].reject(new Error("current failure"));
  await assert.rejects(second, /current failure/);
});

test("E-stop reaches a newly selected worker and remains latched on return", async (t) => {
  t.mock.method(SimulationRobot.prototype, "initialize", async () => {});
  t.mock.method(SimulationRobot.prototype, "dispose", () => {});
  const commands = t.mock.method(SimulationRobot.prototype, "applyCommand");
  t.after(async () => {
    await robot.setBackend("animation");
    await sendCommand({ kind: "estop", engage: false });
  });

  const stop = { kind: "estop", engage: true };
  await sendCommand(stop);
  await robot.setBackend("physics");
  assert.deepEqual(commands.mock.calls[0].arguments, [stop]);
  assert.equal(robot.readTelemetry().mode, "estop");
  await robot.setBackend("animation");
  await sendCommand({ kind: "velocity", vx: 1, vy: 0, wz: 0 });
  assert.equal(robot.getControlState().estop, true);
  assert.equal(robot.readTelemetry().mode, "estop");
});

test("joint configuration callers receive isolated copies of the registry", async () => {
  const configs = await fetchJointConfigs();
  assert.deepEqual(configs, JOINTS);
  configs[0].min_deg = -360;
  assert.notEqual(JOINTS[0].min_deg, configs[0].min_deg);
  assert.deepEqual(await fetchJointConfigs(), JOINTS);
});
