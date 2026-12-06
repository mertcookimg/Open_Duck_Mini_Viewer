// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const windows = process.platform === "win32";
const extension = windows ? "ps1" : "sh";
const scripts = fileURLToPath(new URL("../scripts/", import.meta.url));
const psLiteral = (value) => `'${value.replaceAll("'", "''")}'`;

function workspace(t) {
  const temporaryRoot = fs.realpathSync.native(os.tmpdir());
  const sandbox = fs.mkdtempSync(path.join(temporaryRoot, "duck-startup-"));
  const root = path.join(sandbox, "duck's workspace [check]");
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  for (const script of ["setup", "start-frontend", "start-all"]) {
    const destination = path.join(root, "scripts", `${script}.${extension}`);
    fs.copyFileSync(path.join(scripts, `${script}.${extension}`), destination);
    fs.chmodSync(destination, 0o755);
  }
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  const calls = path.join(sandbox, "npm-calls.txt");
  const installedLock = path.join(root, "node_modules", ".package-lock.json");
  t.after(() => {
    assert.equal(path.dirname(sandbox), temporaryRoot);
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  const npmMock = windows
    ? `$operation = $args -join ' '
$actualCwd = node -p 'process.cwd()'
if ($actualCwd -ne $env:MOCK_ROOT) { throw "Unexpected working directory: [$actualCwd], expected [$env:MOCK_ROOT]" }
Add-Content -LiteralPath $env:MOCK_CALLS -Value $operation
if ($env:MOCK_FAIL -and $operation.StartsWith($env:MOCK_FAIL)) { exit 19 }
if ($args[0] -eq 'ci' -or $args[0] -eq 'install') {
  [System.IO.Directory]::CreateDirectory((Join-Path $env:MOCK_ROOT 'node_modules')) | Out-Null
  [System.IO.File]::WriteAllText((Join-Path $env:MOCK_ROOT 'node_modules/.package-lock.json'), '{}')
}
exit 0
`
    : `#!/usr/bin/env bash
printf '%s\n' "$*" >> "$MOCK_CALLS"
if [[ -n "$MOCK_FAIL" && "$*" == "$MOCK_FAIL"* ]]; then exit 19; fi
if [[ "$1" == ci || "$1" == install ]]; then
  mkdir -p node_modules
  touch node_modules/.package-lock.json
fi
`;
  const bin = path.join(sandbox, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, windows ? "npm.ps1" : "npm"), npmMock, { mode: 0o755 });

  return {
    root,
    installedLock,
    markInstalled() {
      fs.mkdirSync(path.dirname(installedLock), { recursive: true });
      fs.writeFileSync(installedLock, "{}");
      const future = new Date(Date.now() + 60_000);
      fs.utimesSync(installedLock, future, future);
    },
    calls: () =>
      fs.existsSync(calls)
        ? fs.readFileSync(calls, "utf8").trim().split(/\r?\n/).filter(Boolean)
        : [],
    run(script, { fail = "", missingNode = false } = {}) {
      const scriptPath = path.join(root, "scripts", `${script}.${extension}`);
      const option =
        script === "setup"
          ? windows
            ? "-IfNeeded"
            : "--if-needed"
          : script === "start-all"
            ? windows
              ? "-NoBrowser"
              : "--no-browser"
            : "";
      const env = { ...process.env, MOCK_CALLS: calls, MOCK_FAIL: fail, MOCK_ROOT: root };
      const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
      env[pathKey] = `${bin}${path.delimiter}${env[pathKey]}`;
      let executable;
      let args;
      if (windows) {
        const harness = path.join(sandbox, "harness.ps1");
        fs.writeFileSync(
          harness,
          `$ErrorActionPreference = 'Stop'\n${
            missingNode ? "function Get-Command { return $null }\n" : ""
          }& ${psLiteral(scriptPath)} ${option}\n`,
        );
        executable = "powershell.exe";
        args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", harness];
      } else {
        executable = "bash";
        args = [scriptPath, ...(option ? [option] : [])];
      }
      const result = spawnSync(executable, args, {
        cwd: sandbox,
        env,
        encoding: "utf8",
        timeout: 15_000,
        windowsHide: true,
      });
      assert.ifError(result.error);
      return result;
    },
  };
}

test("a failed dependency install stops startup before Vite", (t) => {
  const fixture = workspace(t);
  const result = fixture.run("start-frontend", { fail: "ci" });
  assert.notEqual(result.status, 0, JSON.stringify({ result, calls: fixture.calls() }));
  assert.deepEqual(fixture.calls(), ["ci"]);
  assert.doesNotMatch(result.stdout, /Setup complete/);
});

test("a dev-server failure is returned to the caller", (t) => {
  const fixture = workspace(t);
  fixture.markInstalled();
  const result = fixture.run("start-frontend", { fail: "run dev" });
  assert.notEqual(result.status, 0);
  assert.deepEqual(fixture.calls(), ["run dev -- --port 5173 --strictPort"]);
});

test("setup skips current dependencies but refreshes a changed lockfile", (t) => {
  const fixture = workspace(t);
  fixture.markInstalled();
  const initial = fixture.run("setup");
  assert.equal(initial.status, 0, initial.stderr);
  assert.deepEqual(fixture.calls(), []);
  const past = new Date(Date.now() - 60_000);
  fs.utimesSync(fixture.installedLock, past, past);
  const refreshed = fixture.run("setup");
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.deepEqual(fixture.calls(), ["ci"]);
});

test("start-all propagates a failed dev server", (t) => {
  const fixture = workspace(t);
  fixture.markInstalled();
  const result = fixture.run("start-all", { fail: "run dev" });
  assert.notEqual(result.status, 0);
  assert.deepEqual(fixture.calls(), ["run dev -- --port 5173 --strictPort"]);
});

test("start-all supports spaces, apostrophes and brackets without another server shell", (t) => {
  const fixture = workspace(t);
  fixture.markInstalled();
  const result = fixture.run("start-all");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fixture.calls(), ["run dev -- --port 5173 --strictPort"]);
});

test("missing Node fails setup instead of reporting success", { skip: !windows }, (t) => {
  const fixture = workspace(t);
  const result = fixture.run("setup", { missingNode: true });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Node\.js is not installed/);
  assert.deepEqual(fixture.calls(), []);
});
