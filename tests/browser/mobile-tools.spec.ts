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
