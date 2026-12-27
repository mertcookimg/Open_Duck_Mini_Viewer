// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";

test("a resized side panel keeps its saved width and the same scene across breakpoints", async ({
  page,
}) => {
  await page.goto("./");
  const canvas = page.locator("main canvas");
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
  const original = await canvas.elementHandle();
  const separator = page.getByRole("separator");
  await expect(separator).toHaveAttribute("aria-orientation", "vertical");
  const bounds = (await separator.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y);
  await page.mouse.up();
  const side = page.getByRole("complementary");
  await expect(side).toHaveCSS("width", "340px");

  const stick = page
    .getByText("MOVE (W/A/S/D)", { exact: true })
    .locator("..")
    .locator(".touch-none");
  const box = (await stick.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.15);
  await page.mouse.down();
  try {
    await expect(page.getByText("walking", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(separator).toHaveAttribute("aria-orientation", "horizontal");
    // Changing layouts moves the joystick to a different part of the screen.
    await expect(page.getByText("standing", { exact: true })).toBeVisible();
  } finally {
    await page.mouse.up();
  }
  await expect(side).toHaveAttribute("data-overflow", "1");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(side).toHaveCSS("width", "340px");
  expect(await canvas.evaluate((current, first) => current === first, original)).toBe(true);
  await original.dispose();
  await page.reload();
  await expect(side).toHaveCSS("width", "340px");
});

test("restoring hidden panels reattaches scroll hints and respects a cleared trend selection", async ({
  page,
}) => {
  await page.goto("./");
  const panels = page.getByRole("button", { name: /Panels/ });
  const sides = page.getByRole("complementary");
  await panels.click();
  await page.getByRole("button", { name: "All off" }).click();
  await expect(sides).toHaveCount(0);
  await page.getByRole("button", { name: "All on" }).click();
  await page.keyboard.press("Escape");
  await expect(panels).toHaveAttribute("aria-expanded", "false");
  await expect(sides).toHaveCount(2);
  await expect(sides.first()).toHaveAttribute("data-overflow", "1");
  await expect(sides.last()).toHaveAttribute("data-overflow", "1");
  await page.getByRole("button", { name: "Select joints" }).click();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByText("No joints selected.", { exact: true })).toBeVisible();
  await page.keyboard.down("w");
  try {
    await expect(page.getByText("walking", { exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: /angle history/ })).toHaveCount(0);
  } finally {
    await page.keyboard.up("w");
  }
  await sides.last().evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(sides.last()).toHaveAttribute("data-scroll-bottom", "1");
});

test("keyboard resizing and menu dismissal do not activate unrelated viewer shortcuts", async ({
  page,
}) => {
  await page.goto("./");
  const separator = page.getByRole("separator", { name: "Resize controls" });
  await separator.press("ArrowLeft");
  await expect(separator).toHaveAttribute("aria-valuenow", "290");
  await separator.press("Shift+ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "250");
  await separator.press("End");
  await expect(separator).toHaveAttribute("aria-valuenow", "800");
  await page.setViewportSize({ width: 640, height: 800 });
  await expect(separator).toHaveAttribute("aria-valuemax", "356");
  await expect(separator).toHaveAttribute("aria-valuenow", "356");
  await separator.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "346");
  await separator.press("Home");
  await expect(separator).toHaveAttribute("aria-valuenow", "240");
  await page.setViewportSize({ width: 1280, height: 800 });
  const look = page.getByRole("button", { name: /Look$/ });
  await look.click();
  await page.getByRole("button", { name: /Paint$/ }).click();
  const paint = page.getByRole("toolbar", { name: "Paint tools" });
  const panels = page.getByRole("button", { name: /Panels/ });
  await panels.click();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(panels).toBeFocused();
  await expect(panels).toHaveAttribute("aria-expanded", "false");
  await expect(paint).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(look).toHaveAttribute("aria-pressed", "true");
  await look.click();
  await page.getByRole("button", { name: /Paint$/ }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(look).toHaveAttribute("aria-pressed", "false");
});

test("reading preferences leaves them intact and write failures keep resizing available", async ({
  page,
}) => {
  const key = "open-duck-mini-viewer.column-widths";
  const saved = JSON.stringify({ left: 280, right: 5000, futureSetting: true });
  await page.addInitScript(({ key, saved }) => localStorage.setItem(key, saved), { key, saved });
  await page.goto("./");
  const separator = page.getByRole("separator", { name: "Resize controls" });
  await expect(separator).toHaveAttribute("aria-valuenow", "800");
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
  const read = () => page.evaluate((key) => localStorage.getItem(key), key);
  expect(await read()).toBe(saved);
  await separator.press("ArrowRight");
  await expect.poll(read).toBe(JSON.stringify({ left: 280, right: 790 }));

  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Full", "QuotaExceededError");
    };
  });
  await separator.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "780");
  expect(await read()).toBe(JSON.stringify({ left: 280, right: 790 }));
});

test("editing a constrained panel preserves the other side's saved width and height", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem(
      "open-duck-mini-viewer.panel-visibility",
      JSON.stringify({ battery: true }),
    );
    localStorage.setItem(
      "open-duck-mini-viewer.column-widths",
      JSON.stringify({ left: 500, right: 500 }),
    );
    localStorage.setItem(
      "open-duck-mini-viewer.row-heights",
      JSON.stringify({ top: 500, bottom: 500 }),
    );
  });
  await page.goto("./");
  const telemetry = page.getByRole("separator", { name: "Resize telemetry" });
  const controls = page.getByRole("separator", { name: "Resize controls" });
  const saved = (key: string) =>
    page.evaluate((key) => JSON.parse(localStorage.getItem(`open-duck-mini-viewer.${key}`)!), key);
  await expect(telemetry).toHaveAttribute("aria-valuenow", "348");
  await telemetry.press("ArrowLeft");
  await expect(telemetry).toHaveAttribute("aria-valuenow", "338");
  await expect(controls).toHaveAttribute("aria-valuenow", "348");
  await expect.poll(() => saved("column-widths")).toEqual({ left: 338, right: 500 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(controls).toHaveAttribute("aria-valuenow", "500");

  await page.setViewportSize({ width: 390, height: 900 });
  await expect(controls).toHaveAttribute("aria-orientation", "horizontal");
  const top = await telemetry.getAttribute("aria-valuenow");
  const bottom = Number(await controls.getAttribute("aria-valuenow"));
  const bounds = (await controls.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 20);
  await page.mouse.up();
  await expect(controls).toHaveAttribute("aria-valuenow", String(bottom - 20));
  await expect(telemetry).toHaveAttribute("aria-valuenow", top!);
  await expect.poll(() => saved("row-heights")).toEqual({ top: 500, bottom: bottom - 20 });
  await page.setViewportSize({ width: 390, height: 1600 });
  await expect(telemetry).toHaveAttribute("aria-valuenow", "500");
});
