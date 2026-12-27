// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";
import { observeSimulation } from "../support/observeSimulation";

test("frequent control messages do not accelerate the fixed physics clock", async ({ page }) => {
  await observeSimulation(page);
  await page.goto("./");
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await expect
    .poll(() => page.evaluate(() => window.__simulation.snapshot?.simulation?.state))
    .toBe("running");
  const result = await page.evaluate(async () => {
    const before = window.__simulation.snapshot!.t;
    const start = performance.now();
    let sent = 0;
    const interval = setInterval(() => {
      window.__simulation.worker!.postMessage({
        type: "command",
        command: { kind: "velocity", vx: ++sent % 2 ? 0.3 : 0.2, vy: 0, wz: 0 },
      });
      // Duplicate Resume is idempotent; it must not restart the control clock.
      window.__simulation.worker!.postMessage({
        type: "command",
        command: { kind: "simulation_pause", paused: false },
      });
    }, 4);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    clearInterval(interval);
    window.__simulation.worker!.postMessage({
      type: "command",
      command: { kind: "velocity", vx: 0, vy: 0, wz: 0 },
    });
    return {
      wallSeconds: (performance.now() - start) / 1000,
      simSeconds: window.__simulation.snapshot!.t - before,
      inferenceMs: window.__simulation.snapshot!.simulation!.inferenceMs,
      mode: window.__simulation.snapshot!.mode,
      sent,
    };
  });
  console.log("Worker timing:", JSON.stringify(result));
  expect(result.sent).toBeGreaterThan(50);
  expect(result.mode).toBe("walking");
  expect(result.simSeconds).toBeGreaterThan(0.2);
  expect(result.simSeconds).toBeLessThan(result.wallSeconds * 1.15);
});
