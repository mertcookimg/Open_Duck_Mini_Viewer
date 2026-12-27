// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";

async function ready(page: Page) {
  await expect(page.getByRole("status", { name: "Loading robot…", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /select a part/ })).toBeEnabled();
  await page.waitForLoadState("networkidle");
}

// Count actual GPU work, rather than animation callbacks or React updates.
async function countDraws(page: Page) {
  await page.addInitScript(() => {
    for (const context of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      if (!context) continue;
      for (const name of [
        "drawArrays",
        "drawElements",
        "drawArraysInstanced",
        "drawElementsInstanced",
      ]) {
        const original = Reflect.get(context.prototype, name);
        if (typeof original !== "function") continue;
        Reflect.set(
          context.prototype,
          name,
          function (this: WebGLRenderingContext, ...args: number[]) {
            if (this.canvas instanceof HTMLCanvasElement) {
              const data = this.canvas.dataset;
              data.drawCalls = String(Number(data.drawCalls ?? 0) + 1);
            }
            return Reflect.apply(original, this, args);
          },
        );
      }
    }
  });
}

async function draws(page: Page) {
  return page
    .locator("main canvas")
    .first()
    .evaluate((canvas) => Number(canvas.dataset.drawCalls ?? 0));
}

async function expectRenderingIdle(page: Page) {
  await expect
    .poll(
      async () => {
        const before = await draws(page);
        // This interval measures rendering activity, including any trailing fade.
        await page.waitForTimeout(300);
        return (await draws(page)) - before;
      },
      { timeout: 12_000 },
    )
    .toBe(0);
  const before = await draws(page);
  await page.waitForTimeout(500);
  expect(await draws(page)).toBe(before);
}

test("WebGL failure stays local and Retry 3D recreates the viewer", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value: function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
        if (kind.includes("webgl") && document.documentElement.dataset.allowWebgl !== "yes")
          return null;
        return Reflect.apply(original, this, [kind, ...args]);
      },
    });
  });
  await page.goto("./");
  await expect(page.getByText("3D view unavailable", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Physics Simulation", exact: true })).toBeEnabled();
  await page.evaluate(() => {
    document.documentElement.dataset.allowWebgl = "yes";
  });
  await page.getByRole("button", { name: "Retry 3D", exact: true }).click();
  await expect(page.getByText("3D view unavailable", { exact: true })).toHaveCount(0);
  await ready(page);
  await expect(page.locator("main canvas")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("a lost WebGL context can be retried without reloading the app", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  const canvas = page.locator("main canvas").first();
  const supported = await canvas.evaluate((node) => {
    const context = (node as HTMLCanvasElement).getContext("webgl2");
    const extension = context?.getExtension("WEBGL_lose_context");
    if (!extension) return false;
    extension.loseContext();
    return true;
  });
  expect(supported).toBe(true);
  await expect(page.getByText("3D view unavailable", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry 3D", exact: true }).click();
  await expect(page.getByText("3D view unavailable", { exact: true })).toHaveCount(0);
  await ready(page);
  await expect(page.locator("main canvas")).toHaveCount(1);
});

test.describe("high-density displays", () => {
  test.use({ deviceScaleFactor: 3 });
  test("CAD drawing buffer is capped at two pixels per CSS pixel", async ({ page }) => {
    await page.goto("./");
    await ready(page);
    const size = await page
      .locator("main canvas")
      .first()
      .evaluate((node) => {
        const canvas = node as HTMLCanvasElement;
        const rect = canvas.getBoundingClientRect();
        return {
          dpr: window.devicePixelRatio,
          x: canvas.width / rect.width,
          y: canvas.height / rect.height,
        };
      });
    expect(size.dpr).toBe(3);
    expect(size.x).toBeCloseTo(2, 2);
    expect(size.y).toBeCloseTo(2, 2);
  });
});

test("E-stop stops stationary GPU draws while camera, material and explode controls still render", async ({
  page,
}) => {
  await countDraws(page);
  await page.goto("./");
  await ready(page);
  expect(await draws(page)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expectRenderingIdle(page);
  let before = await draws(page);
  await page.getByRole("button", { name: "rotate right", exact: true }).click();
  await expect.poll(() => draws(page)).toBeGreaterThan(before);
  await expectRenderingIdle(page);
  await page.getByRole("button", { name: /Inspect/ }).click();
  before = await draws(page);
  await page
    .getByRole("combobox", { name: "Rendering style", exact: true })
    .selectOption("wireframe");
  await expect.poll(() => draws(page)).toBeGreaterThan(before);
  await expectRenderingIdle(page);
  before = await draws(page);
  await page.getByRole("checkbox", { name: "Animate (4s loop)", exact: true }).check();
  await expect.poll(() => draws(page)).toBeGreaterThan(before + 500);
  await page.getByRole("checkbox", { name: "Animate (4s loop)", exact: true }).uncheck();
  await expectRenderingIdle(page);
});

test("Physics Simulation pause finishes foot fades then stops GPU draws and resumes", async ({
  page,
}) => {
  await countDraws(page);
  await page.goto("./");
  await ready(page);
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  await expectRenderingIdle(page);
  const before = await draws(page);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expect.poll(() => draws(page)).toBeGreaterThan(before);
});

async function observeViewMatrix(page: Page) {
  // The grid stays at the world origin in Animation, so its model-view matrix
  // is the camera view matrix. Observe actual GPU uploads without exposing
  // viewer internals; the 40-division grid has 164 line vertices.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    const locations = new WeakMap<WebGLUniformLocation, WebGLProgram>();
    const matrices = new WeakMap<WebGLProgram, number[]>();
    const getLocation = gl.getUniformLocation;
    gl.getUniformLocation = function (program, name) {
      const location = getLocation.call(this, program, name);
      if (location && name === "modelViewMatrix") locations.set(location, program);
      return location;
    };
    const upload = gl.uniformMatrix4fv;
    gl.uniformMatrix4fv = function (location, transpose, value, offset = 0, length = 16) {
      const program = location && locations.get(location);
      if (program) matrices.set(program, Array.from(value).slice(offset, offset + length));
      return upload.call(this, location, transpose, value, offset, length);
    };
    const draw = gl.drawArrays;
    gl.drawArrays = function (mode, first, count) {
      if (mode === this.LINES && count === 164 && this.canvas instanceof HTMLCanvasElement) {
        const matrix = matrices.get(this.getParameter(this.CURRENT_PROGRAM));
        if (matrix) this.canvas.dataset.gridViewMatrix = JSON.stringify(matrix);
      }
      return draw.call(this, mode, first, count);
    };
  });
  return () => page.locator("main canvas").first().getAttribute("data-grid-view-matrix");
}

test("repeated camera presets preserve zoom and match the corresponding shortcuts", async ({
  page,
}) => {
  const matrix = await observeViewMatrix(page);
  await page.goto("./");
  await ready(page);
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  await expect.poll(matrix).not.toBeNull();
  for (const [title, key] of [
    ["front (1)", "1"],
    ["side (3)", "3"],
    ["iso (5)", "5"],
    ["top (7)", "7"],
  ]) {
    const preset = page.getByTitle(title, { exact: true });
    const previous = await matrix();
    await preset.click();
    await expect.poll(matrix).not.toBe(previous);
    const first = JSON.parse((await matrix())!) as number[];
    const maxChange = async () => {
      const current = JSON.parse((await matrix())!) as number[];
      return Math.max(...current.map((value, i) => Math.abs(value - first[i])));
    };
    for (let i = 0; i < 5; i++) await preset.click();
    await expect.poll(maxChange).toBeLessThan(1e-5);
    await page.getByTitle(key === "1" ? "side (3)" : "front (1)", { exact: true }).click();
    await expect.poll(maxChange).toBeGreaterThan(0.1);
    await page.keyboard.press(key);
    await expect.poll(maxChange).toBeLessThan(1e-5);
  }
});

test("a camera choice made while an STL loads survives final asset completion", async ({
  page,
}) => {
  const matrix = await observeViewMatrix(page);
  let releaseMesh!: () => void;
  let meshRequested!: () => void;
  const release = new Promise<void>((resolve) => {
    releaseMesh = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    meshRequested = resolve;
  });
  await page.route("**/assets/open_duck_mini_v2/body_front.stl", async (route) => {
    meshRequested();
    await release;
    await route.continue();
  });
  await page.goto("./", { waitUntil: "domcontentloaded" });
  await requested;
  const loading = page.getByRole("status", { name: "Loading robot…", exact: true });
  await expect(loading).toBeVisible();
  await expect(loading).not.toContainText(/\.stl|\.urdf|public\//i);
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  await expect.poll(matrix).not.toBeNull();
  const initial = await matrix();
  await page.getByTitle("front (1)", { exact: true }).click();
  await expect.poll(matrix).not.toBe(initial);
  const chosenView = await matrix();
  releaseMesh();
  await ready(page);
  await expect.poll(matrix).toBe(chosenView);

  // Preserve manual framing through rotation. Reset should then fit the
  // current viewport and keep adapting to subsequent changes in aspect.
  await page.setViewportSize({ width: 320, height: 1100 });
  const canvas = page.locator("main canvas").first();
  await expect
    .poll(() => canvas.evaluate((el) => el.clientHeight / el.clientWidth))
    .toBeGreaterThan(1.5);
  await expect.poll(matrix).toBe(chosenView);
  await page.keyboard.press("0");
  await expect.poll(matrix).not.toBe(chosenView);
  const portrait = await matrix();
  await page.setViewportSize({ width: 1280, height: 560 });
  await expect.poll(matrix).not.toBe(portrait);
});
