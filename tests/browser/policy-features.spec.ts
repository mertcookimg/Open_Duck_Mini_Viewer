// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";
import type { Command, Telemetry } from "../../src/types";

declare global {
  interface Window {
    __policyFeatures: { snapshot: Telemetry | null; commands: Command[] };
  }
}

const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const messages: string[] = [];
  errors.set(page, messages);
  page.on("pageerror", (error) => messages.push(error.message));
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const observed = (window.__policyFeatures = {
      snapshot: null,
      commands: [],
    } as Window["__policyFeatures"]);
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", (event) => {
          if (event.data?.telemetry?.simulation) observed.snapshot = event.data.telemetry;
        });
      }

      postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        const request = message as { type?: string; command?: Command };
        if (request.type === "command" && request.command)
          observed.commands.push(structuredClone(request.command));
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

async function snapshot(page: Page) {
  const result = await page.evaluate(() => window.__policyFeatures.snapshot);
  expect(result).not.toBeNull();
  return result!;
}

async function openPolicy(page: Page) {
  await page.goto("./");
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => window.__policyFeatures.snapshot?.simulation?.state))
    .toBe("running");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
}

function target(frame: Telemetry, joint: string) {
  return frame.joints.find(({ name }) => name === joint)?.target_deg ?? Number.NaN;
}

async function expectController(page: Page, controller: "policy" | "motion" | "pose") {
  await expect
    .poll(() => page.evaluate(() => window.__policyFeatures.snapshot?.simulation?.controller))
    .toBe(controller);
}

async function advance(page: Page, seconds = 0.2) {
  const before = await snapshot(page);
  await expect
    .poll(() => page.evaluate(() => window.__policyFeatures.snapshot!.t))
    .toBeGreaterThan(before.t + seconds);
  return snapshot(page);
}

test("pose sliders drive physical motors and decorative antennas, then controls return to policy", async ({
  page,
}) => {
  await openPolicy(page);
  const roll = page.getByRole("slider", { name: "head_roll", exact: true });
  const antenna = page.getByRole("slider", { name: "left_antenna", exact: true });
  await expect(roll).toBeEnabled();
  await expect(antenna).toBeEnabled();
  expect((await snapshot(page)).joints).toHaveLength(16);

  // Editing while driving takes control without requiring a separate stop/start.
  await page.keyboard.down("w");
  await expect.poll(async () => (await snapshot(page)).mode).toBe("walking");
  await roll.focus();
  await roll.press("Home");
  await roll.press("ArrowRight");
  await page.keyboard.up("w");
  await expectController(page, "pose");
  await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).toBeChecked();
  await expect.poll(async () => target(await snapshot(page), "head_roll")).toBeCloseTo(-29.5, 1);
  await antenna.focus();
  await antenna.press("End");
  await expect.poll(async () => target(await snapshot(page), "left_antenna")).toBe(90);
  const before = await snapshot(page);
  const after = await advance(page);
  expect(after.simulation!.inferenceCount).toBe(before.simulation!.inferenceCount);
  expect(after.poseOverrides).toEqual({ head_roll: -29.5, left_antenna: 90 });
  expect(after.joints.every((joint) => Number.isFinite(joint.angle_deg))).toBe(true);

  await page.getByRole("button", { name: "↺ Home", exact: true }).click();
  await expectController(page, "policy");
  await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).not.toBeChecked();
  await expect
    .poll(async () => (await snapshot(page)).simulation!.inferenceCount)
    .toBeGreaterThan(after.simulation!.inferenceCount!);
  expect((await snapshot(page)).t).toBeGreaterThanOrEqual(after.t);

  await roll.focus();
  await roll.press("End");
  await expectController(page, "pose");
  await roll.blur();
  await page.keyboard.down("w");
  try {
    await expectController(page, "policy");
    await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).not.toBeChecked();
    expect((await snapshot(page)).poseOverrides).toBeNull();
  } finally {
    await page.keyboard.up("w");
  }
  await expect.poll(async () => (await snapshot(page)).mode).toBe("standing");
  await roll.focus();
  await roll.press("Home");
  await expectController(page, "pose");
  await page.getByRole("button", { name: "wave", exact: true }).click();
  await expectController(page, "motion");
  await expect(page.getByRole("checkbox", { name: "Enable", exact: true })).not.toBeChecked();
  expect((await snapshot(page)).poseOverrides).toBeNull();
});

test("disabling the pose editor retains its draft; a brief movement tap releases it", async ({
  page,
}) => {
  await openPolicy(page);
  const roll = page.getByRole("slider", { name: "head_roll", exact: true });
  const enabled = page.getByRole("checkbox", { name: "Enable", exact: true });
  await roll.focus();
  await roll.press("End");
  await expectController(page, "pose");
  await enabled.uncheck();
  await expectController(page, "policy");
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).simulation!.state).toBe("paused");
  await expect(roll).toHaveValue("30");
  await expect(page.getByLabel("Saved target head_roll", { exact: true })).toHaveText(
    "Saved target (off) 30.0°",
  );
  const currentAngle = (await snapshot(page)).joints.find(
    (joint) => joint.name === "head_roll",
  )!.angle_deg;
  await expect(page.getByLabel("Current angle head_roll", { exact: true })).toHaveText(
    `Current ${currentAngle.toFixed(1)}°`,
  );
  await enabled.check();
  await expectController(page, "pose");
  await expect(page.getByLabel("Target angle head_roll", { exact: true })).toHaveText(
    "Target 30.0°",
  );
  await expect(page.getByLabel("Saved target head_roll", { exact: true })).toHaveCount(0);
  expect((await snapshot(page)).poseOverrides).toEqual({ head_roll: 30 });

  const commands = await page.evaluate(() => {
    const start = window.__policyFeatures.commands.length;
    // Both edges occur before the next 20 Hz input sender or React render.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
    return window.__policyFeatures.commands.slice(start);
  });
  expect(commands.filter((command) => command.kind === "velocity")).toEqual([
    { kind: "velocity", vx: 1, vy: 0, wz: 0 },
    { kind: "velocity", vx: 0, vy: 0, wz: 0 },
  ]);
  await expectController(page, "policy");
  await expect(enabled).not.toBeChecked();
  expect((await snapshot(page)).poseOverrides).toBeNull();
});

test("same-frame input cannot bypass walking or E-stop guards", async ({ page }) => {
  await openPolicy(page);
  const sent = await page.evaluate(() => {
    const start = window.__policyFeatures.commands.length;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
    const motion = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "bow",
    )!;
    motion.click();
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
    return window.__policyFeatures.commands.slice(start);
  });
  expect(sent.some((command) => command.kind === "motion")).toBe(false);
  await expectController(page, "policy");

  await page.evaluate(() => {
    const stop = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent === "EMERGENCY STOP",
    )!;
    stop.click();
    const editor = document.querySelector('fieldset[aria-label="Pose Editor"]')!;
    (editor.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w" }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "w" }));
  });
  await expect.poll(async () => (await snapshot(page)).mode).toBe("estop");
  const enabled = page.getByRole("checkbox", { name: "Enable", exact: true });
  await expect(enabled).not.toBeChecked();
  await page.getByRole("button", { name: "RELEASE E-STOP", exact: true }).click();
  await expect(enabled).not.toBeChecked();
  expect((await snapshot(page)).poseOverrides).toBeNull();
});

test("losing joystick pointer capture stops movement without waiting for pointerup", async ({
  page,
}) => {
  await openPolicy(page);
  const stick = page
    .getByText("MOVE (W/A/S/D)", { exact: true })
    .locator("..")
    .locator(".touch-none");
  await stick.scrollIntoViewIfNeeded();
  await stick.evaluate((element) => {
    element.addEventListener(
      "pointerdown",
      (event) => {
        (element as HTMLElement).dataset.pointerId = String((event as PointerEvent).pointerId);
      },
      { once: true },
    );
  });
  const bounds = (await stick.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.15);
  await page.mouse.down();
  try {
    await expect.poll(async () => (await snapshot(page)).mode).toBe("walking");
    await stick.evaluate((element) =>
      element.releasePointerCapture(Number((element as HTMLElement).dataset.pointerId)),
    );
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height * 0.16);
    await expect.poll(async () => (await snapshot(page)).mode).toBe("standing");
  } finally {
    await page.mouse.up();
  }
});

test("Look drives the physical head during policy and motion without changing controllers", async ({
  page,
}) => {
  await openPolicy(page);
  const look = page.getByRole("button", { name: "👀 Look", exact: true });
  await expect(look).toBeEnabled();
  await look.click();
  const canvas = page.locator("main canvas").first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width * 0.8, box!.y + box!.height * 0.35);
  await expect
    .poll(async () => Math.abs(target(await snapshot(page), "head_yaw")))
    .toBeGreaterThan(5);
  const before = await snapshot(page);
  const after = await advance(page);
  expect(after.simulation!.controller).toBe("policy");
  expect(after.simulation!.inferenceCount).toBeGreaterThan(before.simulation!.inferenceCount!);
  expect(
    await page.evaluate(() =>
      window.__policyFeatures.commands.some(
        (command) => command.kind === "look" && !!command.target,
      ),
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "bow", exact: true }).click();
  await expectController(page, "motion");
  await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height * 0.35);
  await expect
    .poll(async () => Math.abs(target(await snapshot(page), "head_yaw")))
    .toBeGreaterThan(5);
  const motion = await snapshot(page);
  expect((await advance(page)).simulation!.inferenceCount).toBe(motion.simulation!.inferenceCount);
  await look.click();
  await expect(look).not.toHaveClass(/bg-duck-600/);
  await expect.poll(async () => Math.abs(target(await snapshot(page), "head_yaw"))).toBeLessThan(1);
  await expectController(page, "motion");
});

test("Center relocates a paused or e-stopped robot while retaining its physical pose and time", async ({
  page,
}) => {
  await openPolicy(page);
  await page.keyboard.down("w");
  try {
    await expect
      .poll(async () => {
        const position = (await snapshot(page)).basePose!.position;
        return Math.hypot(position[0], position[1]);
      })
      .toBeGreaterThan(0.04);
  } finally {
    await page.keyboard.up("w");
  }
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).simulation!.state).toBe("paused");
  const before = await snapshot(page);
  const center = page.getByRole("button", { name: "🎯 Center", exact: true });
  await expect(center).toBeEnabled();
  await center.click();
  await expect
    .poll(async () => Math.hypot(...(await snapshot(page)).basePose!.position.slice(0, 2)))
    .toBeLessThan(1e-9);
  const centered = await snapshot(page);
  expect(centered.t).toBe(before.t);
  expect(centered.joints).toEqual(before.joints);
  expect(centered.basePose!.position[2]).toBe(before.basePose!.position[2]);
  expect(centered.imu.roll_deg).toBeCloseTo(before.imu.roll_deg, 8);
  expect(centered.imu.pitch_deg).toBeCloseTo(before.imu.pitch_deg, 8);
  expect(centered.imu.yaw_deg).toBeCloseTo(0, 8);
  expect(centered.simulation!.inferenceCount).toBe(before.simulation!.inferenceCount);
  expect(centered.simulation!.state).toBe("paused");

  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await page.keyboard.down("w");
  try {
    await expect(center).toBeEnabled();
  } finally {
    await page.keyboard.up("w");
  }
  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).mode).toBe("estop");
  await expect(center).toBeEnabled();
  await center.click();
  await expect
    .poll(async () => Math.hypot(...(await snapshot(page)).basePose!.position.slice(0, 2)))
    .toBeLessThan(1e-9);
  expect((await snapshot(page)).mode).toBe("estop");
});

test("Inspect, axes, camera and paint remain available without altering paused physics", async ({
  page,
}) => {
  await openPolicy(page);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(async () => (await snapshot(page)).simulation!.state).toBe("paused");
  const paused = await snapshot(page);
  await page.getByRole("button", { name: /Inspect/ }).click();
  const explode = page.getByRole("slider", { name: "Explode", exact: true });
  await expect(explode).toBeEnabled();
  await explode.focus();
  await explode.press("End");
  await expect(explode).toHaveValue("1");
  const lock = page.getByRole("checkbox", { name: "Lock pose while exploded", exact: true });
  await expect(lock).toBeEnabled();
  await lock.uncheck();
  await lock.check();
  for (const mode of ["transparent", "wireframe", "xray", "solid"]) {
    await page.getByRole("combobox", { name: "Rendering style", exact: true }).selectOption(mode);
  }
  const animate = page.getByRole("checkbox", { name: "Animate (4s loop)", exact: true });
  await animate.check();
  await expect(explode).toBeDisabled();
  await animate.uncheck();
  await expect(explode).toBeEnabled();
  await explode.focus();
  await explode.press("Home");

  await page.getByRole("button", { name: /Axes/ }).click();
  for (const name of ["World", "Body", "Joints"]) {
    const checkbox = page.getByRole("checkbox", { name, exact: true });
    await checkbox.check();
    await expect(checkbox).toBeChecked();
  }
  await page.getByRole("button", { name: "rotate left", exact: true }).click();
  await page.getByRole("button", { name: "zoom in", exact: true }).click();
  await page.getByRole("button", { name: "F", exact: true }).click();
  await page.getByRole("button", { name: "I", exact: true }).click();
  await page.getByRole("button", { name: "🎨 Paint", exact: true }).click();
  await page.getByRole("button", { name: "🎲 Random", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Object.keys(
            JSON.parse(localStorage.getItem("open-duck-mini-viewer.color-overrides") ?? "{}"),
          ).length,
      ),
    )
    .toBeGreaterThan(10);
  await page.getByTitle("Restore every part", { exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  expect(await snapshot(page)).toEqual(paused);
  await expect(page.locator("main canvas").first()).toBeVisible();
});
