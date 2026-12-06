// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";
import type { Command, Telemetry } from "../../src/types";

const MOTIONS = ["stand", "home", "bow", "wave", "headbang", "dance"] as const;
type MotionName = (typeof MOTIONS)[number];

declare global {
  interface Window {
    __policyMotions: {
      snapshot: Telemetry | null;
      snapshots: { worker: number; telemetry: Telemetry }[];
      commands: { worker: number; command: Command }[];
      activeWorkers: number;
      createdWorkers: number;
    };
  }
}

const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    const observed = (window.__policyMotions = {
      snapshot: null,
      snapshots: [],
      commands: [],
      activeWorkers: 0,
      createdWorkers: 0,
    } as Window["__policyMotions"]);
    window.Worker = class extends NativeWorker {
      private live = true;
      private workerId: number;

      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.workerId = ++observed.createdWorkers;
        observed.activeWorkers++;
        observed.snapshot = null;
        this.addEventListener("message", (event) => {
          const telemetry = event.data?.telemetry as Telemetry | undefined;
          if (!this.live || !telemetry?.simulation) return;
          observed.snapshot = telemetry;
          observed.snapshots.push({ worker: this.workerId, telemetry });
        });
      }

      postMessage(
        message: unknown,
        transferOrOptions?: Transferable[] | StructuredSerializeOptions,
      ) {
        const request = message as { type?: string; command?: Command };
        if (request.type === "command" && request.command) {
          observed.commands.push({
            worker: this.workerId,
            command: structuredClone(request.command),
          });
        }
        if (Array.isArray(transferOrOptions)) super.postMessage(message, transferOrOptions);
        else super.postMessage(message, transferOrOptions);
      }

      terminate() {
        if (this.live) {
          this.live = false;
          observed.activeWorkers--;
        }
        super.terminate();
      }
    };
  });
});

test.afterEach(async ({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

function motionButton(page: Page, name: MotionName) {
  return page.getByRole("button", { name, exact: true });
}

async function expectMotionButtons(page: Page, enabled: boolean) {
  // Check the group in one browser read, including short transition states.
  await expect
    .poll(() =>
      page.getByRole("button").evaluateAll(
        (buttons, names) =>
          names.map((name) => {
            const button = buttons.find((candidate) => candidate.textContent?.trim() === name);
            return button instanceof HTMLButtonElement ? !button.disabled : null;
          }),
        MOTIONS,
      ),
    )
    .toEqual(MOTIONS.map(() => enabled));
}

async function nativeSnapshot(page: Page) {
  const snapshot = await page.evaluate(() => window.__policyMotions.snapshot);
  expect(snapshot).not.toBeNull();
  return snapshot!;
}

async function expectNativeState(page: Page, state: "paused" | "running") {
  await expect
    .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.simulation?.state), {
      timeout: 60_000,
    })
    .toBe(state);
}

async function openPolicy(page: Page) {
  await page.goto("./");
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expectNativeState(page, "running");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Resume walking", exact: true })).toHaveCount(0);
  await expectMotionButtons(page, true);
}

async function selectMotion(page: Page, name: MotionName) {
  await motionButton(page, name).click();
  await expect(motionButton(page, name)).toHaveClass(/bg-duck-600/);
  await expect.poll(() => page.evaluate(() => window.__policyMotions.snapshot?.motion)).toBe(name);
  await expect
    .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.simulation?.controller))
    .toBe("motion");
  await expectNativeState(page, "running");
  await expect(
    page.getByRole("button", { name: "Physics Simulation", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
}

function inferenceCount(snapshot: Telemetry): number {
  const simulation = snapshot.simulation as NonNullable<Telemetry["simulation"]> & {
    inferenceCount?: number;
  };
  expect(
    Number.isFinite(simulation.inferenceCount),
    "native telemetry must expose the inference count",
  ).toBe(true);
  return simulation.inferenceCount!;
}

function target(snapshot: Telemetry, joint: string): number {
  return snapshot.joints.find(({ name }) => name === joint)?.target_deg ?? Number.NaN;
}

function expectFinitePhysics(snapshot: Telemetry) {
  expect(snapshot.basePose).toBeDefined();
  expect(
    [...snapshot.basePose!.position, ...snapshot.basePose!.quaternion].every(Number.isFinite),
  ).toBe(true);
  expect(Math.hypot(...snapshot.basePose!.quaternion)).toBeCloseTo(1, 4);
  expect(
    snapshot.joints.every(
      (joint) => Number.isFinite(joint.angle_deg) && Number.isFinite(joint.target_deg),
    ),
  ).toBe(true);
  expect(snapshot.simulation!.simTime).toBeCloseTo(snapshot.t, 8);
}

async function advanceMotion(page: Page, duration: number) {
  const before = await nativeSnapshot(page);
  const marker = await page.evaluate(() => window.__policyMotions.snapshots.length);
  await expect
    .poll(() => page.evaluate(() => window.__policyMotions.snapshot!.t))
    .toBeGreaterThan(before.t + duration);
  const frames = await page.evaluate(
    (start) => window.__policyMotions.snapshots.slice(start).map(({ telemetry }) => telemetry),
    marker,
  );
  expect(frames.length).toBeGreaterThan(0);
  for (const frame of frames) {
    expect(frame.simulation!.controller).toBe("motion");
    expect(frame.motion).toBe(before.motion);
    expect(inferenceCount(frame)).toBe(inferenceCount(before));
    expectFinitePhysics(frame);
  }
  return frames;
}

test("all six motions drive physical targets while MuJoCo advances with ONNX off", async ({
  page,
}) => {
  await openPolicy(page);
  await selectMotion(page, "stand");
  const started = await nativeSnapshot(page);
  const motionInferenceCount = inferenceCount(started);
  // Assert motor targets, not a stable pose: this physical motion is allowed to fall.
  await expect
    .poll(async () => Math.abs(target(await nativeSnapshot(page), "left_knee")))
    .toBeLessThan(0.5);
  const standFrames = await advanceMotion(page, 0.16);
  expect(standFrames.every((frame) => Math.abs(target(frame, "left_knee")) < 0.5)).toBe(true);

  await selectMotion(page, "home");
  await expect
    .poll(async () => Math.abs(target(await nativeSnapshot(page), "left_knee") - 78.38))
    .toBeLessThan(0.5);
  const homeFrames = await advanceMotion(page, 0.16);
  expect(homeFrames.every((frame) => Math.abs(target(frame, "left_knee") - 78.38) < 0.5)).toBe(
    true,
  );

  await selectMotion(page, "bow");
  await expect.poll(async () => target(await nativeSnapshot(page), "neck_pitch")).toBeLessThan(-5);
  await advanceMotion(page, 0.12);
  const waveStart = await page.evaluate(() => window.__policyMotions.snapshots.length);
  await selectMotion(page, "wave");
  // Wave is a short, non-looping motion. Check the captured frames so sparse
  // polling cannot miss its peak and wait forever on the final neutral target.
  await expect
    .poll(() =>
      page.evaluate(
        (start) =>
          Math.max(
            0,
            ...window.__policyMotions.snapshots
              .slice(start)
              .filter(({ telemetry }) => telemetry.motion === "wave")
              .map(({ telemetry }) =>
                Math.abs(
                  telemetry.joints.find((joint) => joint.name === "left_antenna")!.target_deg,
                ),
              ),
          ),
        waveStart,
      ),
    )
    .toBeGreaterThan(15);
  await advanceMotion(page, 0.12);
  await selectMotion(page, "headbang");
  const headTargets = (await advanceMotion(page, 0.6)).map((frame) => target(frame, "head_pitch"));
  expect(Math.max(...headTargets) - Math.min(...headTargets)).toBeGreaterThan(10);
  await selectMotion(page, "dance");
  const kneeTargets = (await advanceMotion(page, 0.75)).map((frame) => target(frame, "left_knee"));
  expect(Math.max(...kneeTargets) - Math.min(...kneeTargets)).toBeGreaterThan(5);

  const finished = await nativeSnapshot(page);
  expect(inferenceCount(finished)).toBe(motionInferenceCount);
  expect(finished.t).toBeGreaterThan(started.t + 3);
  expect(finished.basePose).not.toEqual(started.basePose);
  expect(await page.evaluate(() => window.__policyMotions.createdWorkers)).toBe(1);
  const commands = await page.evaluate(() =>
    window.__policyMotions.commands.map((entry) => entry.command),
  );
  expect(
    commands.filter((command) => command.kind === "motion").map((command) => command.name),
  ).toEqual([...MOTIONS]);
});

test("walking blocks motions and fresh movement returns directly to policy without resetting physical state", async ({
  page,
}) => {
  await openPolicy(page);
  await page.keyboard.down("w");
  try {
    await expectMotionButtons(page, false);
    await expect
      .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.mode))
      .toBe("walking");
    await expect
      .poll(() =>
        page.evaluate(() => {
          const odom = window.__policyMotions.snapshot?.odom;
          return Math.hypot(odom?.x_m ?? 0, odom?.y_m ?? 0);
        }),
      )
      .toBeGreaterThan(0.06);
  } finally {
    await page.keyboard.up("w");
  }
  await expect
    .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.mode))
    .toBe("standing");
  await expectMotionButtons(page, true);
  await selectMotion(page, "bow");
  await advanceMotion(page, 0.2);
  const before = await nativeSnapshot(page);

  const marker = await page.evaluate(() => ({
    snapshots: window.__policyMotions.snapshots.length,
    commands: window.__policyMotions.commands.length,
  }));
  await page.keyboard.down("w");
  try {
    await expect
      .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.simulation?.controller))
      .toBe("policy");
    await expect
      .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.mode))
      .toBe("walking");
    await expectMotionButtons(page, false);
    await expect
      .poll(async () => inferenceCount(await nativeSnapshot(page)))
      .toBeGreaterThan(inferenceCount(before));
  } finally {
    await page.keyboard.up("w");
  }
  const resumed = await page.evaluate(
    (start) =>
      window.__policyMotions.snapshots
        .slice(start)
        .find((entry) => entry.telemetry.simulation?.controller === "policy")?.telemetry,
    marker.snapshots,
  );
  expect(resumed?.basePose).toBeDefined();
  expect(
    Math.hypot(
      resumed!.basePose!.position[0] - before.basePose!.position[0],
      resumed!.basePose!.position[1] - before.basePose!.position[1],
    ),
  ).toBeLessThan(0.1);
  expect(resumed!.t).toBeGreaterThanOrEqual(before.t);
  expect(
    Math.hypot(resumed!.basePose!.position[0], resumed!.basePose!.position[1]),
  ).toBeGreaterThan(0.015);
  const resets = await page.evaluate(
    (start) =>
      window.__policyMotions.commands
        .slice(start)
        .filter(({ command }) => command.kind === "simulation_reset").length,
    marker.commands,
  );
  expect(resets).toBe(0);
  await expect
    .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.mode))
    .toBe("standing");
  await selectMotion(page, "wave");
  const joystick = page
    .getByText("MOVE (W/A/S/D)", { exact: true })
    .locator("..")
    .locator(".touch-none");
  await joystick.scrollIntoViewIfNeeded();
  const box = await joystick.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height * 0.15);
  await page.mouse.down();
  try {
    await expect
      .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.simulation?.controller))
      .toBe("policy");
    await expect
      .poll(() => page.evaluate(() => window.__policyMotions.snapshot?.mode))
      .toBe("walking");
  } finally {
    await page.mouse.up();
  }
});

test("Pause and E-stop freeze physical motion; reset restores the robot and runs the policy", async ({
  page,
}) => {
  await openPolicy(page);
  await selectMotion(page, "headbang");
  await advanceMotion(page, 0.3);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expectNativeState(page, "paused");
  await expect(
    page.getByRole("status").filter({ hasText: "Paused · motion: headbang" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  const paused = await nativeSnapshot(page);
  await page.waitForTimeout(200);
  expect(await nativeSnapshot(page)).toEqual(paused);
  await page.getByRole("button", { name: "Resume", exact: true }).click();
  await expectNativeState(page, "running");
  await expect(
    page.getByRole("status").filter({ hasText: "Motion: headbang · walking model paused" }),
  ).toBeVisible();
  await advanceMotion(page, 0.2);

  await page.getByRole("button", { name: "EMERGENCY STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "RELEASE E-STOP", exact: true })).toBeVisible();
  await expectNativeState(page, "paused");
  await expect.poll(() => page.evaluate(() => window.__policyMotions.snapshot?.mode)).toBe("estop");
  await expectMotionButtons(page, false);
  const stopped = await nativeSnapshot(page);
  await page.waitForTimeout(200);
  expect(await nativeSnapshot(page)).toEqual(stopped);
  await page.getByRole("button", { name: "RELEASE E-STOP", exact: true }).click();
  await expect(page.getByRole("button", { name: "Resume", exact: true })).toBeEnabled();
  await page.waitForTimeout(200);
  const released = await nativeSnapshot(page);
  expect(released.t).toBe(stopped.t);
  expect(released.basePose).toEqual(stopped.basePose);
  expect(released.simulation!.state).toBe("paused");

  const resetMarker = await page.evaluate(() => window.__policyMotions.snapshots.length);
  await page.getByRole("button", { name: "Reset simulation", exact: true }).click();
  await expectNativeState(page, "running");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await expect(motionButton(page, "headbang")).not.toHaveClass(/bg-duck-600/);
  const reset = await page.evaluate(
    (start) =>
      window.__policyMotions.snapshots
        .slice(start)
        .find(({ telemetry }) => telemetry.simulation?.controller === "policy")?.telemetry,
    resetMarker,
  );
  expect(reset).toBeDefined();
  expect(reset!.t).toBeLessThan(released.t);
  expect(reset!.t).toBeLessThanOrEqual(0.021);
  expect(Math.hypot(reset!.basePose!.position[0], reset!.basePose!.position[1])).toBeLessThan(
    0.005,
  );
  expect(reset!.motion).toBeNull();
  await expect
    .poll(() => page.evaluate(() => window.__policyMotions.snapshot!.t))
    .toBeGreaterThan(reset!.t + 0.1);
  expectFinitePhysics(await nativeSnapshot(page));
});

test("switching to Animation disposes an active physical-motion worker and reselection auto-starts cleanly", async ({
  page,
}) => {
  await openPolicy(page);
  await selectMotion(page, "dance");
  await advanceMotion(page, 0.15);
  await page.getByRole("button", { name: "Animation", exact: true }).click();
  await expect(page.getByRole("button", { name: "Animation", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const marker = await page.evaluate(() => window.__policyMotions.snapshots.length);
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => window.__policyMotions.activeWorkers)).toBe(0);
  expect(await page.evaluate(() => window.__policyMotions.snapshots.length)).toBe(marker);
  await page.getByRole("button", { name: "Physics Simulation", exact: true }).click();
  await expectNativeState(page, "running");
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.__policyMotions.activeWorkers)).toBe(1);
  expect(await page.evaluate(() => window.__policyMotions.createdWorkers)).toBe(2);
  expect((await nativeSnapshot(page)).motion).toBeNull();
  expect((await nativeSnapshot(page)).simulation!.controller).toBe("policy");
});
