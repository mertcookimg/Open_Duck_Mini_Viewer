// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";
import { observeSimulation } from "../support/observeSimulation";

test("physics simulation loads lazily and runs immediately when ready", async ({ page }) => {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => requests.push(request.url()));
  await observeSimulation(page);
  await page.goto("./");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  await expect(page.getByRole("button", { name: "Physics Simulation", exact: true })).toBeVisible();
  expect(requests.some((url) => /policy\.onnx|\.wasm/.test(url))).toBe(false);
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Resume walking", exact: true })).toHaveCount(0);
  const start = await page.evaluate(() => window.__simulation.snapshot?.odom?.x_m);
  expect(start).toBeDefined();
  await page.keyboard.down("w");
  try {
    await expect
      .poll(() => page.evaluate(() => window.__simulation.snapshot?.mode))
      .toBe("walking");
    await expect
      .poll(() => page.evaluate(() => window.__simulation.snapshot?.odom?.x_m))
      .toBeGreaterThan(start! + 0.06);
  } finally {
    await page.keyboard.up("w");
  }
  await expect.poll(() => page.evaluate(() => window.__simulation.snapshot?.mode)).toBe("standing");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Reset simulation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Animation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Animation", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(errors).toEqual([]);
});
