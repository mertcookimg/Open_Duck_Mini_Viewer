// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";
import { observeSimulation } from "../support/observeSimulation";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test("Look reserves one finger for gaze, leaves pinches to the camera and restores orbit on exit", async ({
  page,
  context,
}) => {
  // Pause real physics to compare camera frames while observing gaze commands.
  await observeSimulation(page, { commands: true });
  const count = () =>
    page.evaluate(
      () =>
        window.__simulation.commands.filter((command) => command.kind === "look" && command.target)
          .length,
    );
  await page.goto("./");
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).tap();
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  await expect(pause).toBeEnabled({ timeout: 60_000 });
  await pause.tap();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
  const look = page.getByRole("button", { name: /Look$/ });
  await look.tap();
  await expect(look).toHaveAttribute("aria-pressed", "true");

  const canvas = page.locator("main canvas");
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  // Pausing physics can leave a final footstep fading for up to seven seconds.
  let before = await canvas.screenshot();
  await expect
    .poll(
      async () => {
        const next = await canvas.screenshot();
        const stable = next.equals(before);
        before = next;
        return stable;
      },
      { timeout: 12_000, intervals: [300] },
    )
    .toBe(true);
  await page.touchscreen.tap(x, y);
  await expect.poll(count).toBe(1);

  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", ...xs: number[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: xs.map((x, id) => ({ x, y, id })) });
  await touch("touchStart", x);
  await touch("touchMove", x + 40);
  await expect.poll(count).toBeGreaterThan(1);
  await touch("touchEnd");
  expect((await canvas.screenshot()).equals(before)).toBe(true);

  const beforePinch = await count();
  await touch("touchStart", x - 20, x + 20);
  await touch("touchMove", x - 50, x + 50);
  await touch("touchEnd");
  await expect.poll(async () => (await canvas.screenshot()).equals(before)).toBe(false);
  expect(await count()).toBe(beforePinch);

  await look.tap();
  await expect(look).toHaveAttribute("aria-pressed", "false");
  const zoomed = await canvas.screenshot();
  await touch("touchStart", x);
  await touch("touchMove", x + 40);
  await touch("touchEnd");
  await expect.poll(async () => (await canvas.screenshot()).equals(zoomed)).toBe(false);
  expect(await count()).toBe(beforePinch);
  await cdp.detach();
});

test("Paint suspends gaze until Done and respects resets while painting", async ({ page }) => {
  await observeSimulation(page, { commands: true });
  await page.goto("./");
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).tap();
  const pause = page.getByRole("button", { name: "Pause", exact: true });
  await expect(pause).toBeEnabled({ timeout: 60_000 });
  await pause.tap();
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
  const look = page.getByRole("button", { name: /Look$/ });
  const paint = page.getByRole("button", { name: /Paint$/ });
  const done = page.getByRole("button", { name: "Done", exact: true });
  const canvas = page.locator("main canvas");
  const targets = () =>
    page.evaluate(() =>
      window.__simulation.commands.flatMap((command) =>
        command.kind === "look" ? [command.target] : [],
      ),
    );

  await look.tap();
  await canvas.tap();
  await expect
    .poll(async () => (await targets()).at(-1))
    .toMatchObject({ yaw_deg: expect.any(Number) });
  await paint.tap();
  await expect.poll(async () => (await targets()).at(-1)).toBeNull();
  const suspended = await targets();
  await canvas.tap();
  await done.tap();
  await expect(look).toHaveAttribute("aria-pressed", "true");
  expect(await targets()).toEqual(suspended);
  await canvas.tap();
  await expect
    .poll(async () => (await targets()).at(-1))
    .toMatchObject({ yaw_deg: expect.any(Number) });

  await paint.tap();
  await page.getByRole("button", { name: "Reset simulation", exact: true }).tap();
  await done.tap();
  await expect(look).toHaveAttribute("aria-pressed", "false");
});
