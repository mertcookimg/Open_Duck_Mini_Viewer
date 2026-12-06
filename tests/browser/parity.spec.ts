// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";
import fixture from "../fixtures/duck-policy.json" with { type: "json" };

test("browser ONNX and physics match native fixtures and walk for 20 simulated seconds", async ({
  page,
}) => {
  test.skip(
    Boolean(process.env.PAGES_TEST),
    "Source-module parity runs against the development server.",
  );
  await page.goto("/");
  const result = await page.evaluate(async (reference) => {
    const modulePath = "/src/simulation/engine.ts";
    const { WalkingEngine } = await import(modulePath);
    const engine = await WalkingEngine.load(
      new URL("/simulation/open-duck-v2/", location.href).href,
    );
    try {
      let maxActionError = 0;
      for (const sample of reference.samples) {
        const action = await engine.infer(Float32Array.from(sample.observation));
        action.forEach((v: number, i: number) => {
          maxActionError = Math.max(maxActionError, Math.abs(v - sample.action[i]));
        });
      }
      let maxPositionError = 0;
      let maxObservationError = 0;
      for (let step = 0; step < 3; step++) {
        await engine.step();
        const sample = reference.samples[step];
        sample.qpos.forEach((v, i) => {
          maxPositionError = Math.max(maxPositionError, Math.abs(v - engine.data.qpos[i]));
        });
        sample.observation.forEach((v, i) => {
          maxObservationError = Math.max(
            maxObservationError,
            Math.abs(v - engine.lastObservation[i]),
          );
        });
      }
      engine.reset();
      const stages = [];
      for (const commands of [
        [0, 0, 0],
        [0.1, 0, 0],
        [0.05, 0, 0.4],
        [0, 0, 0],
      ]) {
        const start = Array.from(engine.data.qpos).slice(0, 3) as number[];
        engine.policy.commands.set(commands);
        let minUp = 1;
        let minHeight = 1;
        for (let i = 0; i < 250; i++) {
          await engine.step();
          const q = engine.data.qpos;
          minHeight = Math.min(minHeight, q[2]);
          minUp = Math.min(minUp, 1 - 2 * (q[4] ** 2 + q[5] ** 2));
        }
        stages.push({ start, end: Array.from(engine.data.qpos).slice(0, 7), minUp, minHeight });
      }
      const beforeReset = engine.snapshot("paused", 0);
      engine.reset();
      await engine.step();
      const resetError = Math.max(
        ...fixtureFirst(reference).map((v, i) => Math.abs(v - engine.data.qpos[i])),
      );
      return {
        maxActionError,
        maxPositionError,
        maxObservationError,
        resetError,
        stages,
        simTime: beforeReset.t,
      };
    } finally {
      await engine.dispose();
    }
    function fixtureFirst(data: typeof reference) {
      return data.samples[0].qpos;
    }
  }, fixture);
  console.log("Native/browser validation:", JSON.stringify(result));
  expect(result.maxActionError).toBeLessThan(1e-4);
  expect(result.maxPositionError).toBeLessThan(1e-5);
  expect(result.maxObservationError).toBeLessThan(1e-3);
  expect(result.resetError).toBeLessThan(1e-5);
  expect(result.simTime).toBeCloseTo(20, 5);
  for (const stage of result.stages) {
    expect(stage.minUp).toBeGreaterThan(0.8);
    expect(stage.minHeight).toBeGreaterThan(0.1);
  }
  expect(Number(result.stages[1].end[0]) - result.stages[1].start[0]).toBeGreaterThan(0.05);
  expect(Number(result.stages[2].end[6])).toBeGreaterThan(0.1);
});
