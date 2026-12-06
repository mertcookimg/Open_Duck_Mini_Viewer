// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parsePolicyManifest } from "../src/simulation/manifest.ts";

const manifest = JSON.parse(
  await readFile(
    new URL("../public/simulation/open-duck-v2/manifest.json", import.meta.url),
    "utf8",
  ),
);

test("the bundled manifest satisfies the controller's observation and asset contract", () => {
  assert.deepEqual(parsePolicyManifest(structuredClone(manifest)), manifest);
});

test("malformed dimensions and non-finite control settings fail before runtime loading", () => {
  for (const update of [
    { jointNames: [] },
    { jointNames: Array(manifest.jointNames.length).fill("left_knee") },
    { defaultTargets: [0] },
    { observationSize: 100 },
    { initialQpos: [0, 0, 0, 1, 0, 0, Number.NaN] },
    { timestep: Number.POSITIVE_INFINITY },
    { timestep: 0 },
    { decimation: 0.5 },
    { phasePeriod: 0 },
    { maxMotorVelocity: -1 },
    { commandLimits: [1, -1, 1] },
    { accelerometerBias: [1, 0] },
    { gyroSensor: "" },
    { footBodies: ["left"] },
  ]) {
    assert.throws(
      () => parsePolicyManifest({ ...manifest, ...update }),
      /Invalid walking model configuration/,
    );
  }
  for (const value of [null, [], {}, "invalid"]) {
    assert.throws(() => parsePolicyManifest(value), /Invalid walking model configuration/);
  }
});

test("asset paths remain within the bundled directory and the scene must be downloaded", () => {
  for (const path of [
    "../outside.xml",
    " /outside.xml",
    "/absolute.xml",
    "https://example.com/a",
    "assets/../a",
    "assets\\a",
    "%2e%2e/a",
    "scene.xml?other",
  ]) {
    assert.throws(
      () => parsePolicyManifest({ ...manifest, modelFile: path }),
      /relative asset path/,
    );
    assert.throws(
      () => parsePolicyManifest({ ...manifest, files: [...manifest.files, path] }),
      /relative paths/,
    );
  }
  assert.throws(
    () => parsePolicyManifest({ ...manifest, files: ["robot.xml"] }),
    /including sceneFile/,
  );
  assert.throws(
    () => parsePolicyManifest({ ...manifest, files: [...manifest.files, manifest.files[0]] }),
    /unique relative paths/,
  );
});
