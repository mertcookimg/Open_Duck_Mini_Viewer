// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { controlAvailability } from "../src/robot/controlAvailability.ts";

const physics = {
  backend: "physics",
  estop: false,
  simulation: { state: "running", controller: "motion" },
};

test("backend changes and failed startup cannot expose stale controls or old motion statistics", () => {
  for (const [change, state] of [
    [{ switching: true }, "loading"],
    [{ simulation: undefined }, "loading"],
    [{ error: "worker failed" }, "error"],
    [{ simulation: { state: "error" } }, "error"],
  ]) {
    const result = controlAvailability({ ...physics, ...change });
    assert.equal(result.state, state);
    assert.equal(result.simulation, undefined);
    assert.equal(result.controller, undefined);
    assert.equal(result.canDrive, false);
    assert.equal(result.canEditPose, false);
  }
  const animation = controlAvailability({ ...physics, backend: "animation" });
  assert.equal(animation.simulationReady, false);
  assert.equal(animation.canDrive, true);
});

test("pause allows a new pose, E-stop blocks editing and driving in both modes", () => {
  const running = controlAvailability(physics);
  assert.equal(running.canDrive, true);
  assert.equal(running.controller, "motion");
  const paused = controlAvailability({ ...physics, simulation: { state: "paused" } });
  assert.equal(paused.canDrive, false);
  assert.equal(paused.canEditPose, true);
  for (const backend of ["animation", "physics"]) {
    const stopped = controlAvailability({ ...physics, backend, estop: true });
    assert.equal(stopped.canDrive, false);
    assert.equal(stopped.canEditPose, false);
  }
});
