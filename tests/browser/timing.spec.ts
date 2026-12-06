// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";
import type { Telemetry } from "../../src/types";

declare global {
  interface Window {
    __timing: { worker: Worker | null; snapshot: Telemetry | null };
  }
}

test("frequent control messages do not accelerate the fixed physics clock", async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.__timing = { worker: null, snapshot: null };
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        window.__timing.worker = this;
        this.addEventListener("message", (event) => {
          if (event.data?.type === "snapshot") window.__timing.snapshot = event.data.telemetry;
        });
      }
    };
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await expect
    .poll(() => page.evaluate(() => window.__timing.snapshot?.simulation?.state))
    .toBe("running");
  const result = await page.evaluate(async () => {
    const before = window.__timing.snapshot!.t;
    const start = performance.now();
    let sent = 0;
    const interval = setInterval(() => {
      window.__timing.worker!.postMessage({
        type: "command",
        command: { kind: "velocity", vx: ++sent % 2 ? 0.3 : 0.2, vy: 0, wz: 0 },
      });
      // Duplicate Resume is idempotent; it must not restart the control clock.
      window.__timing.worker!.postMessage({
        type: "command",
        command: { kind: "simulation_pause", paused: false },
      });
    }, 4);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    clearInterval(interval);
    window.__timing.worker!.postMessage({
      type: "command",
      command: { kind: "velocity", vx: 0, vy: 0, wz: 0 },
    });
    return {
      wallSeconds: (performance.now() - start) / 1000,
      simSeconds: window.__timing.snapshot!.t - before,
      inferenceMs: window.__timing.snapshot!.simulation!.inferenceMs,
      mode: window.__timing.snapshot!.mode,
      sent,
    };
  });
  console.log("Worker timing:", JSON.stringify(result));
  expect(result.sent).toBeGreaterThan(50);
  expect(result.mode).toBe("walking");
  expect(result.simSeconds).toBeGreaterThan(0.2);
  expect(result.simSeconds).toBeLessThan(result.wallSeconds * 1.15);
  await page.screenshot({ path: "test-results/official-running.png" });
});
