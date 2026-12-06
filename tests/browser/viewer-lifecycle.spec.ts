// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "@playwright/test";

test("a failed STL download remains visible after the other CAD assets finish loading", async ({
  page,
}) => {
  let failedMesh = false;
  await page.route("**/assets/open_duck_mini_v2/body_front.stl", async (route) => {
    failedMesh = true;
    await route.fulfill({ status: 404, body: "missing test mesh" });
  });
  await page.goto("./");
  await expect(page.getByText("Could not load the robot", { exact: true })).toBeVisible();
  // LoadingManager.onLoad runs after the final successful or failed asset.
  // It must not turn a partial CAD load back into a ready viewer.
  await page.waitForLoadState("networkidle");
  expect(failedMesh).toBe(true);
  await expect(page.getByText("Could not load the robot", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).not.toContainText(/\.stl|\.urdf|public\//i);
  await expect(page.getByRole("status", { name: "Loading robot…", exact: true })).toHaveCount(0);
});

test("keyboard selection in Inspect changes style without orbiting the camera", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("./");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("status", { name: "Loading robot…", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Inspect/ }).click();
  const canvas = page.locator("main canvas").first();
  const style = page.getByRole("combobox", { name: "Rendering style", exact: true });
  await style.focus();
  const before = await canvas.screenshot();
  await style.press("ArrowDown");
  await expect(style).toHaveValue("transparent");
  // Restore the material with a selection event, not a camera shortcut. A
  // leaked ArrowDown handler would leave the camera tilted in the final image.
  await style.selectOption("solid");
  await expect
    .poll(async () => (await canvas.screenshot()).equals(before), { timeout: 5_000 })
    .toBe(true);
  expect(errors).toEqual([]);
});
