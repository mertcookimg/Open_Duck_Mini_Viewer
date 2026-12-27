// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";

test("loading completes after a collapsed viewer regains height following camera input", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let releaseMesh!: () => void;
  const gate = new Promise<void>((resolve) => {
    releaseMesh = resolve;
  });
  await page.route("**/assets/open_duck_mini_v2/body_front.stl", async (route) => {
    await gate;
    await route.continue().catch(() => {});
  });
  try {
    await page.goto("./", { waitUntil: "domcontentloaded" });
    const loading = page.getByRole("status", { name: "Loading robot…", exact: true });
    await expect(loading).toBeVisible();
    const random = page.getByTitle("Give every part a random colour");
    await page.getByRole("button", { name: /Paint$/ }).click();
    await expect(random).toBeDisabled();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.getByTitle("front (1)", { exact: true }).click();
    const collapsedViewer = await page.addStyleTag({
      content: "main { flex: none !important; height: 0 !important; min-height: 0 !important; }",
    });
    const height = () =>
      page.locator("main canvas").evaluate((canvas) => canvas.parentElement!.clientHeight);
    await expect.poll(height).toBe(0);
    releaseMesh();
    await page.waitForLoadState("networkidle");
    await collapsedViewer.evaluate((style) => {
      style.parentNode?.removeChild(style);
    });
    await expect.poll(height).toBeGreaterThan(0);
    await expect(loading).toHaveCount(0);
    await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
    await page.getByRole("button", { name: "zoom in", exact: true }).click();
    await page.getByRole("button", { name: /Paint$/ }).click();
    await expect(random).toBeEnabled();
  } finally {
    releaseMesh();
  }
});

async function colors(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem("open-duck-mini-viewer.color-overrides") ?? "{}"),
  );
}

test.describe("touch painting", () => {
  test.use({ viewport: { width: 900, height: 800 }, hasTouch: true });

  test("a two-finger camera gesture and cancelled touch do not paint; single taps still do", async ({
    page,
    context,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("./");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
    await page.getByRole("button", { name: /Paint$/ }).click();
    const canvas = page.locator("main canvas");
    const bounds = (await canvas.boundingBox())!;
    // This point is on the head in the default fitted view. Prove it is paintable
    // before asserting that a gesture ending there must not be treated as a tap.
    const point = { x: bounds.x + bounds.width * 0.5, y: bounds.y + bounds.height * 0.45 };
    await page.touchscreen.tap(point.x, point.y);
    await expect.poll(async () => Object.keys(await colors(page)).length).toBe(1);
    await page.getByTitle("Restore every part", { exact: true }).click();
    await expect.poll(() => colors(page)).toEqual({});

    const cdp = await context.newCDPSession(page);
    // Chromium releases lower touch IDs first. The stationary second finger
    // must end before the moving first finger to reproduce the original bug.
    const first = { id: 22, x: bounds.x + 40, y: bounds.y + bounds.height * 0.35 };
    const second = { id: 11, ...point };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [first, second],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ ...first, x: first.x - 12 }, second],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // Allow React's persistence effect to run so an accidental paint cannot
    // pass merely because localStorage has not been updated yet.
    await page.waitForTimeout(100);
    expect(await colors(page)).toEqual({});

    await page.locator("main").getByRole("button", { name: "reset", exact: true }).click();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ id: 33, ...point }],
    });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await page.waitForTimeout(100);
    expect(await colors(page)).toEqual({});
    await page.touchscreen.tap(point.x, point.y);
    await expect.poll(async () => Object.keys(await colors(page)).length).toBe(1);
    await cdp.detach();
    expect(errors).toEqual([]);
  });
});
