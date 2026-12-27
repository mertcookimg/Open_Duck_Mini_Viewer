// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Locator } from "@playwright/test";

async function expectReachable(control: Locator) {
  await expect(control).toBeVisible();
  expect(
    await control.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const hit = document.elementFromPoint(
        bounds.x + bounds.width / 2,
        bounds.y + bounds.height / 2,
      );
      return (
        bounds.left >= 0 &&
        bounds.right <= innerWidth &&
        bounds.top >= 0 &&
        bounds.bottom <= innerHeight &&
        hit !== null &&
        element.contains(hit)
      );
    }),
  ).toBe(true);
}

for (const viewport of [
  { width: 375, height: 812 },
  { width: 320, height: 568 },
]) {
  test(`viewer tools and camera presets remain reachable at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("./");
    await page.waitForLoadState("networkidle");
    const iso = page.getByRole("button", { name: "I", exact: true });
    const paint = page.getByRole("button", { name: "🎨 Paint", exact: true });
    for (const backend of ["Animation", "Physics Simulation"]) {
      await page.getByRole("button", { name: backend, exact: true }).click();
      if (backend === "Physics Simulation") {
        await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
          timeout: 60_000,
        });
      }
      for (const name of ["I", "zoom in", "rotate left", "👀 Look", "🎨 Paint", "🎯 Center"]) {
        await expectReachable(page.getByRole("button", { name, exact: true }));
      }
      await iso.click();
      await paint.click();
      const done = page.getByRole("button", { name: "Done", exact: true });
      await done.scrollIntoViewIfNeeded();
      await expectReachable(done);
      await expectReachable(iso);
      await done.click();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
  });
}

test("Axes and Inspect share a roomy scene and stay usable when it shrinks", async ({ page }) => {
  await page.goto("./");
  const axes = page.getByRole("button", { name: "Axes", exact: true });
  const inspect = page.getByRole("button", { name: "Inspect", exact: true });
  const world = page.getByRole("checkbox", { name: "World" });
  const style = page.getByRole("combobox", { name: "Rendering style" });
  await axes.click();
  await inspect.click();
  await expectReachable(world);
  await expectReachable(style);
  await world.check();
  await style.focus();
  await style.selectOption("wireframe");
  await expect(world).toBeChecked();
  await expectReachable(page.getByRole("button", { name: "zoom in" }));

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(axes).toHaveAttribute("aria-expanded", "false");
  await expectReachable(style);
  await axes.click();
  await expect(inspect).toHaveAttribute("aria-expanded", "false");
  await expect(world).toBeChecked();
  await inspect.click();
  await expect(axes).toHaveAttribute("aria-expanded", "false");
  await expect(style).toHaveValue("wireframe");
  await page.keyboard.press("Escape");
  await expect(inspect).toBeFocused();
  await expect(style).toBeHidden();

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.getByRole("separator")).toHaveAttribute("aria-orientation", "vertical");
  await inspect.click();
  await axes.click();
  await expectReachable(world);
  await expectReachable(style);
  await page.locator("main canvas").click();
  await expect(world).toBeHidden();
  await expect(style).toBeHidden();
});

test.describe("compact viewer controls", () => {
  test.use({ hasTouch: true });
  test("landscape, short desktop and narrow portrait keep camera and inspection controls usable", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 568, height: 320 });
    await page.goto("./");
    await page.getByRole("button", { name: "Physics Simulation", exact: true }).tap();
    const pause = page.getByRole("button", { name: "Pause", exact: true });
    await expect(pause).toBeEnabled({ timeout: 60000 });
    await pause.tap();
    await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
    const inspect = page.getByRole("button", { name: "Inspect", exact: true });
    const camera = page.getByRole("button", { name: "zoom in" });
    for (const [width, height] of [
      [568, 320],
      [667, 375],
      [844, 390],
      [320, 568],
      [390, 844],
      [768, 1024],
      [1024, 600],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole("separator")).toHaveAttribute(
        "aria-orientation",
        width < 500 ? "horizontal" : "vertical",
      );
      for (const name of [
        "rotate right",
        "zoom in",
        "I",
        "👀 Look",
        "🎨 Paint",
        "🎯 Center",
        "↺ Home",
        "Axes",
        "Inspect",
      ]) {
        await expectReachable(page.getByRole("button", { name, exact: true }));
      }
      await inspect.tap();
      await expectReachable(inspect);
      await expectReachable(page.getByRole("button", { name: "↺ Home" }));
      const style = page.getByRole("combobox", { name: "Rendering style" });
      await expectReachable(style);
      const lock = page.getByRole("checkbox", { name: "Lock pose while exploded" });
      await lock.scrollIntoViewIfNeeded();
      await expectReachable(lock);
      await inspect.tap();
      await expectReachable(camera);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      );
    }
  });
});

test.describe("phone joystick gestures", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });
  test("two thumbs can move and turn together, then rotation releases both sticks", async ({
    page,
    context,
  }) => {
    await page.goto("./");
    const move = page.getByRole("group", { name: "MOVE (W/A/S/D)" });
    const turn = page.getByRole("group", { name: "TURN (Q/E)" });
    const moveWell = move.locator(".touch-none");
    const turnWell = turn.locator(".touch-none");
    await expectReachable(moveWell);
    await expectReachable(turnWell);
    await expectReachable(page.getByRole("button", { name: "EMERGENCY STOP" }));
    const a = (await moveWell.boundingBox())!;
    const b = (await turnWell.boundingBox())!;
    expect(a.y).toBeCloseTo(b.y);
    const forward = { x: a.x + a.width / 2, y: a.y + a.height / 4, id: 1 };
    const clockwise = { x: b.x + 0.75 * b.width, y: b.y + b.height / 2, id: 2 };
    const session = await context.newCDPSession(page);
    try {
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [forward, clockwise],
      });
      await expect(move).toContainText("0.00, 0.50");
      await expect(turn).toContainText("0.50, 0.00");
      await expect(page.getByText("walking", { exact: true })).toBeVisible();
      await page.setViewportSize({ width: 812, height: 375 });
      await expect(page.getByRole("separator")).toHaveAttribute("aria-orientation", "vertical");
      await expect(move).toContainText("0.00, 0.00");
      await expect(turn).toContainText("0.00, 0.00");
      await expect(page.getByText("standing", { exact: true })).toBeVisible();
    } finally {
      await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await session.detach();
    }
  });
});
