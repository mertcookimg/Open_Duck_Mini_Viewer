// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";
import type { Telemetry } from "../../src/types";

declare global {
  interface Window {
    __compatibility: { telemetry: Telemetry | null; liveWorkers: number };
  }
}

const browserMessages = new WeakMap<Page, string[]>();

async function expectViewerReady(page: Page) {
  const canvas = page.locator("main canvas").first();
  const unavailable = page.getByText("3D view unavailable", { exact: true });
  await expect(canvas.or(unavailable).first()).toBeVisible();
  expect(
    await unavailable.isVisible(),
    "WebGL initialization failed; see browser-console.txt and the Playwright trace",
  ).toBe(false);
  await expect(canvas).toBeVisible();
  await expect(page.getByRole("status", { name: "Loading robot…", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
}

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  browserMessages.set(page, messages);
  page.on("console", (message) => {
    if (message.type() === "warning" || message.type() === "error")
      messages.push(`[${message.type()}] ${message.text()}`);
  });
  page.on("pageerror", (error) => messages.push(`[pageerror] ${error.stack ?? error.message}`));
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const observed = (window.__compatibility = {
      telemetry: null,
      liveWorkers: 0,
    } as Window["__compatibility"]);
    window.Worker = class extends NativeWorker {
      private live = true;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        observed.liveWorkers++;
        this.addEventListener("message", (event) => {
          if (this.live && event.data?.type === "snapshot")
            observed.telemetry = event.data.telemetry;
        });
      }
      terminate() {
        if (this.live) {
          this.live = false;
          observed.liveWorkers--;
        }
        super.terminate();
      }
    };
  });
});

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status !== testInfo.expectedStatus) {
    await testInfo.attach("browser-console.txt", {
      body: (browserMessages.get(page) ?? []).join("\n") || "No browser warnings or errors.",
      contentType: "text/plain",
    });
  }
});

test("Animation starts, responds to keys and edits poses without a simulation worker", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Animation", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expectViewerReady(page);
  await page.keyboard.down("w");
  await expect(page.getByText("walking", { exact: true })).toBeVisible();
  await page.keyboard.up("w");
  await expect(page.getByText("standing", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "stand", exact: true }).click();
  const knee = page.getByRole("slider", { name: "left_knee", exact: true });
  await expect.poll(async () => Math.abs(Number(await knee.inputValue()))).toBeLessThan(0.5);
  await knee.focus();
  await knee.press("ArrowRight");
  await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).toBeChecked();
  await page.getByRole("button", { name: "↺ Home", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).not.toBeChecked();
  const look = page.getByRole("button", { name: "👀 Look", exact: true });
  await look.click();
  const canvas = await page.locator("main canvas").first().boundingBox();
  expect(canvas).not.toBeNull();
  await page.mouse.move(canvas!.x + canvas!.width * 0.8, canvas!.y + canvas!.height * 0.35);
  await expect
    .poll(async () =>
      Math.abs(
        Number(await page.getByRole("slider", { name: "head_yaw", exact: true }).inputValue()),
      ),
    )
    .toBeGreaterThan(1);
  await look.click();
  expect(await page.evaluate(() => window.__compatibility.liveWorkers)).toBe(0);
  expect(errors).toEqual([]);
});

test("Physics Simulation runs ONNX and physics, pauses, resets and switches back cleanly", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./");
  await expectViewerReady(page);
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.simulation?.state), {
      timeout: 90_000,
    })
    .toBe("running");
  await expect
    .poll(() =>
      page.evaluate(() => window.__compatibility.telemetry?.simulation?.inferenceCount ?? 0),
    )
    .toBeGreaterThan(1);
  await page.keyboard.down("w");
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.mode))
    .toBe("walking");
  await page.keyboard.up("w");
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.mode))
    .toBe("standing");
  const head = page.getByRole("slider", { name: "head_roll", exact: true });
  await head.focus();
  await head.press("End");
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.simulation?.controller))
    .toBe("pose");
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.poseOverrides?.head_roll))
    .toBe(30);
  await page.getByRole("button", { name: "↺ Home", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.simulation?.controller))
    .toBe("policy");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.simulation?.state))
    .toBe("paused");
  const paused = await page.evaluate(() => window.__compatibility.telemetry!);
  await page.waitForTimeout(150);
  expect((await page.evaluate(() => window.__compatibility.telemetry!)).t).toBe(paused.t);
  expect(paused.basePose!.position.every(Number.isFinite)).toBe(true);
  await page.getByRole("button", { name: "Reset simulation", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__compatibility.telemetry?.simulation?.state))
    .toBe("running");
  await page.getByRole("button", { name: "Animation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Animation", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => page.evaluate(() => window.__compatibility.liveWorkers)).toBe(0);
  await expect(page.getByRole("slider", { name: "left_knee", exact: true })).toBeEnabled();
  expect(errors).toEqual([]);
});
