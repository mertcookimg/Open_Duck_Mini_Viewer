// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { parsePolicyManifest } from "../src/simulation/manifest.ts";

const root = new URL("../public/simulation/open-duck-v2/", import.meta.url);
const manifest = parsePolicyManifest(
  JSON.parse(await readFile(new URL("manifest.json", root), "utf8")),
);

test("the CAD package contains the URDF, its referenced meshes and attribution", async () => {
  const cad = new URL("../public/assets/open_duck_mini_v2/", import.meta.url);
  const urdf = await readFile(new URL("robot.urdf", cad), "utf8");
  const meshes = new Set(
    Array.from(
      urdf.matchAll(/<mesh\b[^>]*\bfilename="package:\/\/\/([^"]+)"/g),
      ([, file]) => file,
    ),
  );
  assert.ok(meshes.size > 0);
  assert.deepEqual(
    (await readdir(cad)).sort(),
    ["LICENSE", "NOTICE", "robot.urdf", ...meshes].sort(),
  );
});

test("every bundled runtime asset has exactly one matching SHA-256 record", async () => {
  const required = [...new Set([manifest.modelFile, ...manifest.files])].sort();
  assert.deepEqual(
    Object.keys(manifest.sha256).sort(),
    required,
    "hash coverage must match downloaded assets",
  );
  for (const file of required) {
    const expected = manifest.sha256[file];
    assert.match(expected, /^[a-f0-9]{64}$/, `invalid SHA-256 for ${file}`);
    const bytes = await readFile(new URL(file, root));
    if (file.endsWith(".xml")) {
      assert.equal(
        bytes.includes(13),
        false,
        `${file} must use LF line endings before its SHA-256 is recorded`,
      );
    }
    const actual = createHash("sha256").update(bytes).digest("hex");
    assert.equal(
      actual,
      expected,
      `${file} differs from its pinned manifest; update provenance intentionally`,
    );
  }
});

test("recorded Animation data identifies the bundled policy and command settings", async () => {
  const gait = JSON.parse(
    await readFile(new URL("../src/robot/data/officialGait.json", import.meta.url), "utf8"),
  );
  const fixture = JSON.parse(
    await readFile(new URL("./fixtures/animation-gait-reference.json", import.meta.url), "utf8"),
  );
  assert.equal(gait.source.policySha256, manifest.sha256[manifest.modelFile]);
  assert.equal(fixture.sourcePolicySha256, manifest.sha256[manifest.modelFile]);
  assert.deepEqual(
    gait.source.uiToPolicyScale,
    manifest.commandLimits.map((limit, i) => limit * (i === 0 ? 1 : -1)),
  );
  assert.deepEqual(gait.jointNames, manifest.jointNames);
  assert.equal(gait.periodSeconds, manifest.phasePeriod * manifest.decimation * manifest.timestep);
});
