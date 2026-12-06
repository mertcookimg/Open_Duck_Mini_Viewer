// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Euler, Quaternion, Vector3 } from "three";
import {
  GAIT_PERIOD_SECONDS,
  gaitQuaternion,
  sampleOfficialGait,
} from "../src/robot/gaitSampler.ts";

const recorded = JSON.parse(
  await readFile(new URL("../src/robot/data/officialGait.json", import.meta.url), "utf8"),
);
const reference = JSON.parse(
  await readFile(new URL("./fixtures/animation-gait-reference.json", import.meta.url), "utf8"),
);
const TAU = 2 * Math.PI;

function close(actual, expected, tolerance, context) {
  assert.equal(actual.length, expected.length, `${context}: vector length`);
  for (let i = 0; i < expected.length; i++) {
    assert.ok(
      Number.isFinite(actual[i]) && Math.abs(actual[i] - expected[i]) <= tolerance,
      `${context}[${i}]: ${actual[i]} vs ${expected[i]}`,
    );
  }
}

function continuousChannels(sample) {
  // Contacts are thresholded states and deliberately change discontinuously.
  return [
    ...recorded.jointNames.map((name) => sample.angles[name]),
    sample.height,
    sample.roll,
    sample.pitch,
    ...sample.velocity,
  ];
}

test("recorded animation contains every command-grid point and a complete 0.54 s period", () => {
  assert.equal(GAIT_PERIOD_SECONDS, 0.54);
  assert.equal(recorded.phaseSamples, 27);
  assert.equal(recorded.jointNames.length, 14);
  assert.equal(new Set(recorded.jointNames).size, 14);
  assert.equal(recorded.source.policySha256, reference.sourcePolicySha256);
  const expected = [];
  for (const x of [-1, 0, 1]) {
    for (const y of [-1, 0, 1]) {
      for (const yaw of [-1, 0, 1]) expected.push([x, y, yaw].join(","));
    }
  }
  assert.deepEqual(
    recorded.profiles.map((profile) => profile.command.join(",")).sort(),
    expected.sort(),
  );
  assert.deepEqual(reference.profiles.map((profile) => profile.command.join(",")).sort(), expected);
  for (const profile of recorded.profiles) {
    assert.equal(profile.jointCoefficients.length, 14);
    assert.equal(profile.bodyCoefficients.length, 3);
    for (const coefficients of [...profile.jointCoefficients, ...profile.bodyCoefficients]) {
      assert.equal(coefficients.length, 1 + 2 * recorded.harmonics);
      assert.ok(coefficients.every(Number.isFinite));
    }
    assert.equal(profile.contacts.length, 27);
    assert.ok(
      profile.contacts.every((feet) => feet.length === 2 && feet.every((v) => v >= 0 && v <= 1)),
    );
  }
});

test("all 27 grid profiles agree with the independently saved fitted log samples", () => {
  for (const profile of reference.profiles) {
    assert.equal(profile.phases.length, 27);
    for (let frame = 0; frame < profile.phases.length; frame++) {
      const phase = profile.phases[frame];
      assert.ok(Math.abs(phase - (TAU * frame) / 27) < 1e-7, "fixture phase index changed");
      const sample = sampleOfficialGait(phase, profile.command);
      close(
        recorded.jointNames.map((name) => sample.angles[name]),
        profile.fittedJoints[frame],
        1e-6,
        `${profile.command} frame ${frame} joints`,
      );
      close(
        [sample.height, sample.roll, sample.pitch],
        profile.fittedBody[frame],
        1e-6,
        `${profile.command} frame ${frame} body`,
      );
    }
  }
});

test("sampled curves stay within the heldout native-pose error budget", (t) => {
  let squaredJointError = 0;
  let jointCount = 0;
  let maxJointError = 0;
  let maxHeightError = 0;
  let maxTiltError = 0;
  for (const profile of reference.profiles) {
    for (let frame = 0; frame < profile.phases.length; frame++) {
      const sample = sampleOfficialGait(profile.phases[frame], profile.command);
      for (let joint = 0; joint < recorded.jointNames.length; joint++) {
        const error =
          sample.angles[recorded.jointNames[joint]] - profile.actualJoints[frame][joint];
        squaredJointError += error ** 2;
        maxJointError = Math.max(maxJointError, Math.abs(error));
        jointCount++;
      }
      maxHeightError = Math.max(
        maxHeightError,
        Math.abs(sample.height - profile.actualBody[frame][0]),
      );
      maxTiltError = Math.max(
        maxTiltError,
        Math.abs(sample.roll - profile.actualBody[frame][1]),
        Math.abs(sample.pitch - profile.actualBody[frame][2]),
      );
    }
  }
  const rms = Math.sqrt(squaredJointError / jointCount);
  assert.ok(rms < 0.01, `aggregate heldout joint RMS ${rms} rad`);
  assert.ok(maxJointError < 0.051, `heldout max joint error ${maxJointError} rad`);
  assert.ok(maxHeightError < 0.0025, `heldout height error ${maxHeightError} m`);
  assert.ok(maxTiltError < 0.035, `heldout tilt error ${maxTiltError} rad`);
  t.diagnostic(
    `Heldout joints: RMS ${rms.toFixed(7)} rad, max ${maxJointError.toFixed(7)} rad; height max ${(maxHeightError * 1000).toFixed(3)} mm.`,
  );
});

test("phase wrap is continuous and arbitrary whole cycles preserve the pose", () => {
  for (const command of [
    ...recorded.profiles.map((profile) => profile.command),
    [0.4, -0.7, 0.2],
  ]) {
    const seam = continuousChannels(sampleOfficialGait(0, command));
    close(
      continuousChannels(sampleOfficialGait(TAU - 1e-7, command)),
      seam,
      1e-6,
      `${command} left seam`,
    );
    close(
      continuousChannels(sampleOfficialGait(1e-7, command)),
      seam,
      1e-6,
      `${command} right seam`,
    );
    const phase = 0.83;
    const expected = continuousChannels(sampleOfficialGait(phase, command));
    close(
      continuousChannels(sampleOfficialGait(phase + 11 * TAU, command)),
      expected,
      1e-12,
      "positive cycles",
    );
    close(
      continuousChannels(sampleOfficialGait(phase - 7 * TAU, command)),
      expected,
      1e-12,
      "negative cycles",
    );
  }
});

test("continuous pose and speed channels do not jump at command-cell boundaries", () => {
  for (const phase of [0, 0.71, 2.4, 5.9]) {
    for (let axis = 0; axis < 3; axis++) {
      for (const boundary of [-1, 0, 1]) {
        const center = [0.35, -0.6, 0.55];
        center[axis] = boundary;
        const before = [...center];
        const after = [...center];
        before[axis] -= 1e-7;
        after[axis] += 1e-7;
        const expected = continuousChannels(sampleOfficialGait(phase, center));
        close(
          continuousChannels(sampleOfficialGait(phase, before)),
          expected,
          1e-6,
          `axis ${axis} boundary ${boundary} left`,
        );
        close(
          continuousChannels(sampleOfficialGait(phase, after)),
          expected,
          1e-6,
          `axis ${axis} boundary ${boundary} right`,
        );
      }
    }
  }
});

test("out-of-range and non-finite inputs produce bounded, finite animation samples", () => {
  assert.deepEqual(sampleOfficialGait(0.6, [5, -9, 2]), sampleOfficialGait(0.6, [1, -1, 1]));
  assert.deepEqual(
    sampleOfficialGait(0.6, [Number.NaN, Infinity, -Infinity]),
    sampleOfficialGait(0.6, [0, 0, 0]),
  );
  assert.deepEqual(sampleOfficialGait(Number.NaN, []), sampleOfficialGait(0, [0, 0, 0]));
  assert.deepEqual(sampleOfficialGait(Infinity, [0.3]), sampleOfficialGait(0, [0.3, 0, 0]));
  for (let phase = -TAU; phase <= TAU; phase += 0.13) {
    const sample = sampleOfficialGait(phase, [0.42, -0.27, 0.63]);
    assert.ok(continuousChannels(sample).every(Number.isFinite));
    assert.ok(sample.height > 0.08 && sample.height < 0.3, `base height ${sample.height}`);
    assert.equal(sample.contacts.length, 2);
    assert.ok(sample.contacts.every((contact) => typeof contact === "boolean"));
  }
});

test("recorded mean velocities retain W/S, A/D and Q/E physical directions", () => {
  for (const [command, axis, direction] of [
    [[1, 0, 0], 0, 1],
    [[-1, 0, 0], 0, -1],
    [[0, -1, 0], 1, 1], // A: +left in the robot frame.
    [[0, 1, 0], 1, -1],
    [[0, 0, -1], 2, 1], // Q: +counterclockwise yaw.
    [[0, 0, 1], 2, -1],
  ]) {
    const sample = sampleOfficialGait(0, command);
    assert.ok(
      sample.velocity[axis] * direction > 0.01,
      `wrong direction for ${command}: ${sample.velocity}`,
    );
  }
  assert.ok(Math.hypot(...sampleOfficialGait(0, [0, 0, 0]).velocity) < 0.001);
});

test("body quaternions are unit rotations in the same Z-up frame as the logged pose", () => {
  for (const [roll, pitch, yaw] of [
    [0, 0, 0],
    [0.3, -0.2, 1.7],
    [-0.7, 0.4, -2.8],
    [0, 0, Math.PI / 2],
  ]) {
    const [w, x, y, z] = gaitQuaternion(roll, pitch, yaw);
    assert.ok(Math.abs(Math.hypot(w, x, y, z) - 1) < 1e-12);
    const actual = new Quaternion(x, y, z, w);
    const expected = new Quaternion().setFromEuler(new Euler(roll, pitch, yaw, "ZYX"));
    assert.ok(Math.abs(actual.dot(expected)) > 1 - 1e-12);
  }
  const [w, x, y, z] = gaitQuaternion(0, 0, Math.PI / 2);
  const forward = new Vector3(1, 0, 0).applyQuaternion(new Quaternion(x, y, z, w));
  assert.ok(
    forward.distanceTo(new Vector3(0, 1, 0)) < 1e-12,
    "positive yaw must turn forward toward robot-left",
  );
});
