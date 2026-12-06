// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { buildLicenseFiles, syncLicenseFiles } from "../scripts/runtime-licenses.mjs";

async function fixture(t) {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, "duck-license-"));
  t.after(async () => {
    assert.equal(dirname(root), parent);
    await rm(root, { recursive: true, force: true });
  });
  const license = "Copyright (c) Test Author\nTest permission notice.\n";
  const manifest = {
    schemaVersion: 1,
    packages: [
      {
        name: "runtime",
        version: "1.0.0",
        license: "MIT",
        documents: [
          {
            file: "licenses/runtime-LICENSE.txt",
            sourceUrl: "https://example.com/runtime/1.0.0/LICENSE",
            revision: "1.0.0",
            sha256: createHash("sha256").update(license).digest("hex"),
          },
        ],
      },
    ],
  };
  const lock = {
    packages: {
      "": { name: "viewer" },
      "node_modules/runtime": { version: "1.0.0", license: "MIT" },
      "node_modules/dev-tool": { version: "2.0.0", license: "MIT", dev: true },
    },
  };
  await mkdir(join(root, "third_party/licenses"), { recursive: true });
  await writeFile(join(root, "third_party/licenses/runtime-LICENSE.txt"), license);
  await writeFile(join(root, "LICENSE"), "Project license\n");
  await writeFile(join(root, "NOTICE"), "Project copyright notice\n");
  const save = async () => {
    await writeFile(
      join(root, "third_party/runtime-license-sources.json"),
      JSON.stringify(manifest),
    );
    await writeFile(join(root, "package-lock.json"), JSON.stringify(lock));
  };
  await save();
  return { root, manifest, lock, license, save };
}

test("license generation preserves source notices and verifies the actual distribution", async (t) => {
  const { root, license } = await fixture(t);
  assert.equal(await syncLicenseFiles({ root }), 3);
  await syncLicenseFiles({ root, check: true });
  const generated = await readFile(join(root, "public/licenses/THIRD-PARTY-NOTICES.txt"), "utf8");
  assert.ok(generated.includes(license));
  assert.ok(generated.includes("runtime@1.0.0 (MIT)"));
  assert.ok(generated.includes("https://example.com/runtime/1.0.0/LICENSE"));
  await assert.rejects(syncLicenseFiles({ root, check: true, dist: true }), /missing or stale/);
  await mkdir(join(root, "dist/licenses"), { recursive: true });
  for (const [name, text] of await buildLicenseFiles(root)) {
    await writeFile(join(root, "dist/licenses", name), text);
  }
  await syncLicenseFiles({ root, check: true, dist: true });
  await writeFile(join(root, "dist/licenses/THIRD-PARTY-NOTICES.txt"), "truncated notice");
  await assert.rejects(syncLicenseFiles({ root, check: true, dist: true }), /missing or stale/);
});

test("new or upgraded runtime dependencies require matching license records", async (t) => {
  const { root, lock, save } = await fixture(t);
  lock.packages["node_modules/runtime"].version = "1.1.0";
  await save();
  await assert.rejects(buildLicenseFiles(root), /version does not match/);
  lock.packages["node_modules/runtime"].version = "1.0.0";
  lock.packages["node_modules/runtime/node_modules/@vendor/native"] = {
    version: "3.0.0",
    license: "BSD-3-Clause",
  };
  await save();
  await assert.rejects(
    buildLicenseFiles(root),
    /Missing runtime license entry: @vendor\/native@3.0.0/,
  );
});

test("changed license text or project notices cannot pass stale-output checks", async (t) => {
  const { root, manifest, save } = await fixture(t);
  await syncLicenseFiles({ root });
  await writeFile(join(root, "NOTICE"), "Updated project attribution\n");
  await assert.rejects(syncLicenseFiles({ root, check: true }), /NOTICE.txt is missing or stale/);
  manifest.packages[0].documents[0].sha256 = "0".repeat(64);
  await save();
  await assert.rejects(buildLicenseFiles(root), /hash mismatch/);
});

test("missing documents and paths outside the license directory are rejected", async (t) => {
  const { root, manifest, save } = await fixture(t);
  manifest.packages[0].documents[0].file = "licenses/../../LICENSE";
  await save();
  await assert.rejects(buildLicenseFiles(root), /Invalid license document/);
  manifest.packages[0].documents = [];
  await save();
  await assert.rejects(buildLicenseFiles(root), /No license documents/);
});

test("shared documents preserve explanatory notes and reject conflicting provenance", async (t) => {
  const { root, manifest, save } = await fixture(t);
  const original = manifest.packages[0].documents[0];
  original.note = "Canonical license text; author credit is listed separately.";
  original.sourcePath = "package/LICENSE";
  manifest.packages.push({
    name: "dev-tool",
    version: "2.0.0",
    license: "MIT",
    documents: [{ ...original }],
  });
  await save();
  const text = (await buildLicenseFiles(root)).get("THIRD-PARTY-NOTICES.txt");
  assert.ok(text.includes(`Document note: ${original.note}`));
  assert.ok(text.includes("Path in source: package/LICENSE"));
  manifest.packages[1].documents[0].note = "A different origin for the same document";
  await save();
  await assert.rejects(buildLicenseFiles(root), /Conflicting provenance/);
});
