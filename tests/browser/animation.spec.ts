// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

declare global {
  interface Window {
    __animationWorkerCount: number;
  }
}

async function trackRuntimeLoads(page: Page, context: BrowserContext) {
  const runtimeRequests: string[] = [];
  const errors: string[] = [];
  context.on("request", (request) => {
    if (/\/simulation\/open-duck-v2\/|\.(?:onnx|wasm)(?:[?#]|$)/.test(request.url())) {
      runtimeRequests.push(request.url());
    }
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.__animationWorkerCount = 0;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        window.__animationWorkerCount++;
        super(url, options);
      }
    };
  });
  return async () => {
    expect(await page.evaluate(() => window.__animationWorkerCount)).toBe(0);
    expect(runtimeRequests, "Animation must not download physics/inference assets").toEqual([]);
    expect(errors).toEqual([]);
  };
}

function poseSlider(page: Page, joint: string) {
  // The visible joint label shares its enclosing row with the range input.
  return page
    .getByText(joint, { exact: true })
    .locator("..")
    .locator("..")
    .locator("input[type=range]");
}

test("Animation walks and turns with keyboard and joystick without loading a runtime", async ({
  page,
  context,
}) => {
  const assertLightweight = await trackRuntimeLoads(page, context);
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Animation", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const knee = poseSlider(page, "left_knee");
  await expect(knee).toBeAttached();
  const initialKnee = Number(await knee.inputValue());
  await page.keyboard.down("w");
  await expect(page.getByText("walking", { exact: true })).toBeVisible();
  await expect
    .poll(async () => Math.abs(Number(await knee.inputValue()) - initialKnee))
    .toBeGreaterThan(1);
  await expect(page.getByRole("button", { name: "🎯 Center", exact: true })).toBeEnabled();
  await page.screenshot({ path: "test-results/animation-recorded-walk.png" });
  // Losing focus clears a held movement key even if its keyup is swallowed.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(page.getByText("standing", { exact: true })).toBeVisible();
  await page.keyboard.up("w");

  await page.keyboard.down("q");
  await expect(page.getByText("walking", { exact: true })).toBeVisible();
  await page.keyboard.up("q");
  await expect(page.getByText("standing", { exact: true })).toBeVisible();

  const joystick = page
    .getByText("MOVE (W/A/S/D)", { exact: true })
    .locator("..")
    .locator(".touch-none");
  await joystick.scrollIntoViewIfNeeded();
  const box = await joystick.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height * 0.15);
  await page.mouse.down();
  try {
    await expect(page.getByText("walking", { exact: true })).toBeVisible();
  } finally {
    await page.mouse.up();
  }
  await expect(page.getByText("standing", { exact: true })).toBeVisible();
  await assertLightweight();
});

test("Animation retains motions, pose editing and pointer-driven Look", async ({
  page,
  context,
}) => {
  const assertLightweight = await trackRuntimeLoads(page, context);
  await page.goto("./");
  const knee = poseSlider(page, "left_knee");
  const stand = page.getByRole("button", { name: "stand", exact: true });
  await expect(stand).toBeEnabled();
  await stand.click();
  await expect.poll(async () => Math.abs(Number(await knee.inputValue()))).toBeLessThan(0.5);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  // Observe several 30 Hz telemetry ticks: a spurious stop command would
  // cancel the motion and restore the bent-knee home pose on the next tick.
  await page.waitForTimeout(120);
  await expect(stand).toHaveClass(/bg-duck-600/);
  await expect.poll(async () => Math.abs(Number(await knee.inputValue()))).toBeLessThan(0.5);

  // A real keyboard adjustment of the slider must enable the pose override.
  await knee.focus();
  const firstStep =
    Number(await knee.getAttribute("min")) + Number(await knee.getAttribute("step"));
  await knee.press("Home");
  await knee.press("ArrowRight");
  await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).toBeChecked();
  await expect(knee).toHaveValue(String(firstStep));
  const clearPose = page.getByRole("button", { name: "↺ Home", exact: true });
  await expect(clearPose).toBeEnabled();
  await clearPose.click();
  await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).not.toBeChecked();

  const look = page.getByRole("button", { name: "👀 Look", exact: true });
  await expect(look).toBeEnabled();
  await look.click();
  await expect(look).toHaveClass(/bg-duck-600/);
  const canvas = page.locator("main canvas").first();
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.8, box!.y + box!.height * 0.35);
  await expect
    .poll(async () => Math.abs(Number(await poseSlider(page, "head_yaw").inputValue())))
    .toBeGreaterThan(1);
  await look.click();
  await expect(look).not.toHaveClass(/bg-duck-600/);
  await assertLightweight();
});
