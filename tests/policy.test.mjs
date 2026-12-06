// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { WalkingPolicy } from "../src/simulation/policy.ts";

const config = JSON.parse(
  await readFile(
    new URL("../public/simulation/open-duck-v2/manifest.json", import.meta.url),
    "utf8",
  ),
);
const fixture = JSON.parse(
  await readFile(new URL("./fixtures/duck-policy.json", import.meta.url), "utf8"),
);

function close(actual, expected, tolerance, context) {
  assert.equal(actual.length, expected.length, `${context}: vector length`);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= tolerance,
      `${context}[${i}]: ${actual[i]} vs ${expected[i]}`,
    );
  }
}

function stateFor(sample) {
  // The pinned model has a 7-element free-root pose and 6-element root
  // velocity followed by the 14 actuated joints in manifest order.
  assert.equal(sample.qpos.length, config.jointNames.length + 7);
  assert.equal(sample.qvel.length, config.jointNames.length + 6);
  return {
    gyro: sample.gyro,
    accelerometer: sample.accelerometer,
    positions: sample.qpos.slice(7),
    velocities: sample.qvel.slice(6),
    contacts: sample.contacts,
  };
}

test("the first three native steps match without reconstructing controller state", () => {
  const policy = new WalkingPolicy(config);
  for (const sample of fixture.samples.slice(0, 3)) {
    policy.commands.set(sample.commands);
    close(
      policy.observe(stateFor(sample)),
      sample.observation,
      1e-7,
      `observation at ${sample.time}`,
    );
    close(policy.acceptAction(sample.action), sample.targets, 1e-7, `targets at ${sample.time}`);
  }
});

test("native zero/forward/turn/stop fixtures preserve observation order and action history", () => {
  for (const sample of fixture.samples) {
    const policy = new WalkingPolicy(config);
    const state = stateFor(sample);
    // Fixtures are sparse. Restore the three preceding actions and target
    // values recorded by Python using the controller's public state/API.
    for (const action of sample.previousActions.toReversed()) policy.acceptAction(action);
    policy.targets.set(sample.previousTargets);
    policy.commands.set(sample.commands);
    const previousPhase = (sample.phase - 1 + config.phasePeriod) % config.phasePeriod;
    for (let i = 0; i < previousPhase; i++) policy.observe(state);
    close(
      policy.observe(state),
      sample.observation,
      1e-7,
      `${sample.stage} observation at ${sample.time}`,
    );
    close(
      policy.acceptAction(sample.action),
      sample.targets,
      1e-7,
      `${sample.stage} targets at ${sample.time}`,
    );
  }
});

test("reset clears velocity, target, action history and walking phase together", () => {
  const sample = fixture.samples[0];
  const state = stateFor(sample);
  const policy = new WalkingPolicy(config);
  policy.setVelocity(1, -1, 1);
  for (let i = 0; i < 40; i++) {
    policy.observe(state);
    policy.acceptAction(fixture.samples[i % fixture.samples.length].action);
  }
  policy.reset();
  assert.deepEqual(Array.from(policy.commands), [0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(policy.targets), config.defaultTargets);
  const fresh = new WalkingPolicy(config);
  assert.deepEqual(policy.observe(state), fresh.observe(state));
  assert.deepEqual(policy.acceptAction(sample.action), fresh.acceptAction(sample.action));
});

test("WASD/QE and joystick directions map to policy metres/second and radians/second", () => {
  const policy = new WalkingPolicy(config);
  for (const [input, expected] of [
    [
      [1, 0, 0],
      [0.15, 0, 0],
    ], // W / stick up: forward
    [
      [-1, 0, 0],
      [-0.15, 0, 0],
    ], // S: backward
    [
      [0, -1, 0],
      [0, 0.2, 0],
    ], // A / stick left: policy +left
    [
      [0, 1, 0],
      [0, -0.2, 0],
    ], // D / stick right
    [
      [0, 0, -1],
      [0, 0, 1],
    ], // Q: counterclockwise
    [
      [0, 0, 1],
      [0, 0, -1],
    ], // E: clockwise
    [
      [3, -3, 3],
      [0.15, 0.2, -1],
    ], // clamp full deflection
    [
      [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
      [0, 0, 0],
    ],
  ]) {
    policy.setVelocity(...input);
    close(policy.commands.slice(0, 3), expected, 1e-12, `controls ${input}`);
    close(policy.commands.slice(3), [0, 0, 0, 0], 0, "neutral head command");
  }
});

test("a bad model output is rejected without contaminating the next observation", () => {
  const policy = new WalkingPolicy(config);
  const state = stateFor(fixture.samples[0]);
  for (const action of [
    [0],
    Array(config.jointNames.length).fill(Number.NaN),
    Array(config.jointNames.length).fill(Number.POSITIVE_INFINITY),
  ]) {
    assert.throws(() => policy.acceptAction(action), /invalid joint actions/);
  }
  assert.deepEqual(policy.observe(state), new WalkingPolicy(config).observe(state));
});
