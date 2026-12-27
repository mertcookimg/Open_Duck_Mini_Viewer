// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";

type Backend = "Animation" | "Physics Simulation";

async function colors(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem("open-duck-mini-viewer.color-overrides") ?? "{}"),
  );
}

async function openPaint(page: Page, backend: Backend) {
  await page.goto("./");
  if (backend === "Physics Simulation") {
    await page.getByRole("button", { name: backend, exact: true }).click();
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
      timeout: 60_000,
    });
  }
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Paint$/ }).click();
  await expect(page.getByRole("toolbar", { name: "Paint tools", exact: true })).toBeVisible();
  const bounds = (await page.locator("main canvas").boundingBox())!;
  return {
    // The head in the default fitted view. Each test proves that its fixture
    // actually selects a part before making assertions about selection.
    target: { x: bounds.x + bounds.width * 0.5, y: bounds.y + bounds.height * 0.45 },
    background: { x: bounds.x + 20, y: bounds.y + bounds.height * 0.45 },
  };
}

async function resetColors(page: Page) {
  await page.getByTitle("Restore every part", { exact: true }).click();
  await expect.poll(() => colors(page)).toEqual({});
}

for (const backend of ["Animation", "Physics Simulation"] as const) {
  test.describe(`${backend} paint picking`, () => {
    test.use({ viewport: { width: 900, height: 800 } });

    test("a background click preserves the selected part for palette changes", async ({ page }) => {
      const { target, background } = await openPaint(page, backend);
      const targetLabel = page.getByLabel("Paint target", { exact: true });
      await page.mouse.move(target.x, target.y);
      await expect(targetLabel).toContainText("Target");
      await expect(targetLabel).toHaveAttribute("title", /\S/);
      const previewLink = (await targetLabel.getAttribute("title"))!;
      await page.mouse.click(target.x, target.y);
      await expect.poll(async () => Object.keys(await colors(page)).length).toBe(1);
      const [link] = Object.keys(await colors(page));
      expect(link).toBe(previewLink);
      await expect.poll(() => colors(page)).toEqual({ [link]: "#facc15" });

      await page.getByTitle("#ef4444", { exact: true }).click();
      await expect.poll(() => colors(page)).toEqual({ [link]: "#ef4444" });
      await expect(targetLabel).toContainText("Selected");
      await expect(targetLabel).toHaveAttribute("title", link);
      await page.mouse.click(background.x, background.y);
      await page.getByTitle("#3b82f6", { exact: true }).click();
      await expect.poll(() => colors(page)).toEqual({ [link]: "#3b82f6" });
      await expect(targetLabel).toContainText("Selected");
      await expect(targetLabel).toHaveAttribute("title", link);

      const reset = page.getByTitle("Restore the last-clicked part to its original colour");
      await reset.click();
      await expect.poll(() => colors(page)).toEqual({});
      const code = page.getByRole("textbox", { name: "Paint color hex code" });
      await code.focus();
      await code.press("Tab");
      await expect(reset).toBeDisabled();
      await expect.poll(() => colors(page)).toEqual({});
      await code.fill("aabbcc");
      await code.press("Tab");
      await expect.poll(() => colors(page)).toEqual({ [link]: "#aabbcc" });
    });

    test("a tap paints its pointerdown target even when the camera moves before release", async ({
      page,
    }) => {
      const { target } = await openPaint(page, backend);
      await page.mouse.click(target.x, target.y);
      await expect.poll(async () => Object.keys(await colors(page)).length).toBe(1);
      const initial = await colors(page);
      const [link] = Object.keys(initial);
      await resetColors(page);

      // Run the view change after the canvas picks the part. A single real
      // click avoids 17 browser round trips inside the 600 ms tap window.
      await page.evaluate(() => {
        window.addEventListener(
          "pointerdown",
          () => {
            const press = (key: string) =>
              window.dispatchEvent(new KeyboardEvent("keydown", { key }));
            press("7");
            for (let step = 0; step < 16; step++) press("-");
          },
          { once: true },
        );
      });
      await page.mouse.click(target.x, target.y);
      await expect.poll(() => colors(page)).toEqual(initial);

      // Prove the camera change matters: re-picking the release position would
      // no longer select the original part. No app-internal imports are used,
      // so this regression also runs against the GitHub Pages build.
      await resetColors(page);
      await page.mouse.click(target.x, target.y);
      await page.waitForTimeout(100);
      expect(await colors(page)).not.toHaveProperty(link);
    });
  });
}
