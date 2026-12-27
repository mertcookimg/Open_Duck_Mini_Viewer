// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";
import { observeSimulation } from "../support/observeSimulation";

async function expectSimulationState(page: Page, state: "paused" | "running") {
  await expect
    .poll(() => page.evaluate(() => window.__simulation.snapshot?.simulation?.state), {
      timeout: 60_000,
    })
    .toBe(state);
}

test.beforeEach(async ({ page }) => {
  await observeSimulation(page);
});

test("a failed model download shows an error and retries with one fresh worker", async ({
  page,
  context,
}) => {
  let attempts = 0;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Context routing includes requests made by the dedicated simulation worker.
  await context.route("**/simulation/open-duck-v2/policy.onnx", async (route) => {
    if (attempts++ === 0) await route.fulfill({ status: 503, body: "unavailable" });
    else await route.continue();
  });
  await page.goto("./");
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  const retry = page.getByRole("button", { name: "Retry Physics Simulation", exact: true });
  await expect(retry).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("alert")).not.toContainText(/\.onnx|\.wasm|policy\.onnx/i);
  await expect(
    page.getByRole("status", { name: "Loading Physics Simulation…", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Pause|Resume)$/ })).toBeDisabled();
  expect(await page.evaluate(() => window.__simulation.activeWorkers)).toBe(0);

  await retry.click();
  await expectSimulationState(page, "running");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  expect(attempts).toBe(2);
  expect(await page.evaluate(() => window.__simulation.activeWorkers)).toBe(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the policy loads alongside the scene and a failed scene closes the worker", async ({
  page,
  context,
}) => {
  let policyRequested = false;
  let sceneRequested = false;
  context.on("request", (request) => {
    if (request.url().endsWith("/policy.onnx")) policyRequested = true;
  });
  let releaseScene!: () => void;
  const heldScene = new Promise<void>((resolve) => {
    releaseScene = resolve;
  });
  await context.route("**/simulation/open-duck-v2/scene.xml", async (route) => {
    sceneRequested = true;
    await heldScene;
    await route.fulfill({ status: 503, body: "unavailable" });
  });
  await page.goto("./");
  try {
    await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
    await expect.poll(() => sceneRequested && policyRequested, { timeout: 60_000 }).toBe(true);
  } finally {
    releaseScene();
  }
  await expect(page.getByRole("button", { name: "Retry Physics Simulation" })).toBeEnabled();
  expect(await page.evaluate(() => window.__simulation.activeWorkers)).toBe(0);
});

test("switching to Animation cancels a pending model load before starting another", async ({
  page,
  context,
}) => {
  let firstRequest = true;
  let intercepted = false;
  let releaseDownload!: () => void;
  const heldDownload = new Promise<void>((resolve) => {
    releaseDownload = resolve;
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route("**/simulation/open-duck-v2/policy.onnx", async (route) => {
    if (firstRequest) {
      firstRequest = false;
      intercepted = true;
      await heldDownload;
      // Terminating the first worker may already have cancelled its request.
      await route.continue().catch(() => {});
    } else {
      await route.continue();
    }
  });
  try {
    await page.goto("./");
    await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
    await expect.poll(() => intercepted, { timeout: 60_000 }).toBe(true);
    const loading = page.getByRole("status", { name: "Loading Physics Simulation…", exact: true });
    await expect(loading).toBeVisible();
    await expect(loading).not.toContainText(/\.onnx|\.wasm|MuJoCo|Runtime/i);
    await page.getByRole("button", { name: "Animation", exact: true }).click();
    await expect(page.getByRole("button", { name: "Animation", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(await page.evaluate(() => window.__simulation.activeWorkers)).toBe(0);
    await expect(loading).toHaveCount(0);
    releaseDownload();

    await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
    await expectSimulationState(page, "running");
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
    await expect(loading).toHaveCount(0);
    expect(await page.evaluate(() => window.__simulation.activeWorkers)).toBe(1);
    expect(await page.evaluate(() => window.__simulation.createdWorkers)).toBe(2);
    expect(errors).toEqual([]);
  } finally {
    releaseDownload();
  }
});

test("E-stop stays latched in both directions across an Animation/physics switch", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expectSimulationState(page, "paused");
  expect(await page.evaluate(() => window.__simulation.snapshot?.mode)).toBe("estop");
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: "RELEASE E-STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__simulation.snapshot?.simulation?.state)).toBe("paused");
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await page.keyboard.down("w");
  await expect.poll(() => page.evaluate(() => window.__simulation.snapshot?.mode)).toBe("walking");
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.__simulation.snapshot?.mode)).toBe("estop");
  await page.getByRole("button", { name: "Animation", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__simulation.activeWorkers)).toBe(0);
  await page.keyboard.up("w");
  await page.getByRole("button", { name: "RELEASE E-STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "EMERGENCY STOP", exact: true })).toBeVisible();
});

test.describe("narrow touch layout", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("mode controls remain accessible; Pause and blur clear a held movement command", async ({
    page,
  }) => {
    await page.goto("./");
    const official = page.getByRole("button", { name: "Physics Simulation", exact: true });
    await expect(official).toBeInViewport();
    await official.tap();
    await expectSimulationState(page, "running");
    const pause = page.getByRole("button", { name: "Pause", exact: true });
    await expect(pause).toBeEnabled();
    await expect(pause).toBeInViewport();
    await expect(
      page.getByRole("button", { name: "Reset simulation", exact: true }),
    ).toBeInViewport();
    await page.keyboard.down("w");
    await expect
      .poll(() => page.evaluate(() => window.__simulation.snapshot?.mode))
      .toBe("walking");
    await page.getByRole("button", { name: "Pause", exact: true }).tap();
    await expectSimulationState(page, "paused");
    const pausedTime = await page.evaluate(() => window.__simulation.snapshot!.t);
    // A stopped clock must stay stopped, even while the original key is held.
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__simulation.snapshot!.t)).toBe(pausedTime);
    await page.getByRole("button", { name: "Resume", exact: true }).tap();
    await expect
      .poll(() => page.evaluate(() => window.__simulation.snapshot!.t))
      .toBeGreaterThan(pausedTime + 0.04);
    expect(await page.evaluate(() => window.__simulation.snapshot?.mode)).toBe("standing");

    await page.keyboard.up("w");
    await page.keyboard.down("w");
    await expect
      .poll(() => page.evaluate(() => window.__simulation.snapshot?.mode))
      .toBe("walking");
    // Exercise the real blur listener without depending on OS focus policy.
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await expectSimulationState(page, "paused");
    await page.keyboard.up("w");
    await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeInViewport();
    await page.getByRole("button", { name: "Resume", exact: true }).tap();
    await expectSimulationState(page, "running");
    expect(await page.evaluate(() => window.__simulation.snapshot?.mode)).toBe("standing");
  });
});
