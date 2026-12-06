// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { expect, test, type Page } from "@playwright/test";
import type { Command } from "../../src/types";

type Backend = "Animation" | "Physics Simulation";
type Velocity = Pick<Extract<Command, { kind: "velocity" }>, "vx" | "vy" | "wz">;

declare global {
  interface Window {
    __mixedInputCommands: Command[];
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const NativeWorker = window.Worker;
    window.__mixedInputCommands = [];
    window.Worker = class extends NativeWorker {
      postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        const request = message as { type?: string; command?: Command };
        if (request.type === "command" && request.command)
          window.__mixedInputCommands.push(structuredClone(request.command));
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
});

function stick(page: Page, label: "MOVE (W/A/S/D)" | "TURN (Q/E)") {
  return page.getByText(label, { exact: true }).locator("..");
}

function displayedInput(page: Page, label: "MOVE (W/A/S/D)" | "TURN (Q/E)") {
  return stick(page, label).locator(".tabular-nums");
}

async function openBackend(page: Page, backend: Backend) {
  await page.goto("./");
  await page.getByRole("button", { name: backend, exact: true }).click();
  if (backend === "Physics Simulation")
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
      timeout: 60_000,
    });
}

async function holdForward(page: Page) {
  const move = stick(page, "MOVE (W/A/S/D)").locator(".touch-none");
  await move.scrollIntoViewIfNeeded();
  const box = (await move.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.15);
  await page.mouse.down();
  await expect(displayedInput(page, "MOVE (W/A/S/D)")).toHaveText("0.00, 0.70");
}

async function expectVelocity(page: Page, backend: Backend, expected: Velocity) {
  if (backend === "Physics Simulation") {
    await expect
      .poll(() =>
        page.evaluate(() => {
          const command = window.__mixedInputCommands
            .filter((entry) => entry.kind === "velocity")
            .at(-1);
          if (!command) return null;
          // Pointer coordinates can introduce sub-pixel floating-point noise.
          return {
            vx: Number(command.vx.toFixed(3)),
            vy: Number(command.vy.toFixed(3)),
            wz: Number(command.wz.toFixed(3)),
          };
        }),
      )
      .toEqual(expected);
  }
  const moving = Object.values(expected).some((value) => value !== 0);
  if (moving) await expect(page.getByText("walking", { exact: true })).toBeVisible();
  else await expect(page.getByText("walking", { exact: true })).toHaveCount(0);
}

for (const backend of ["Animation", "Physics Simulation"] as const) {
  test(`${backend} combines keyboard and joystick input and preserves either source on release`, async ({
    page,
  }) => {
    await openBackend(page, backend);
    try {
      await holdForward(page);
      await expectVelocity(page, backend, { vx: 0.7, vy: 0, wz: 0 });
      await page.keyboard.down("q");
      await expectVelocity(page, backend, { vx: 0.7, vy: 0, wz: -1 });
      await expect(displayedInput(page, "TURN (Q/E)")).toHaveText("-1.00, 0.00");

      await page.keyboard.up("q");
      await expectVelocity(page, backend, { vx: 0.7, vy: 0, wz: 0 });
      await expect(displayedInput(page, "TURN (Q/E)")).toHaveText("0.00, 0.00");

      await page.keyboard.down("q");
      await expectVelocity(page, backend, { vx: 0.7, vy: 0, wz: -1 });
      await page.mouse.up();
      await expectVelocity(page, backend, { vx: 0, vy: 0, wz: -1 });
      await expect(displayedInput(page, "MOVE (W/A/S/D)")).toHaveText("0.00, 0.00");
      await expect(displayedInput(page, "TURN (Q/E)")).toHaveText("-1.00, 0.00");
      await page.keyboard.up("q");
      await expectVelocity(page, backend, { vx: 0, vy: 0, wz: 0 });

      // Reverse the input roles: the TURN stick must not erase keyboard movement.
      await page.keyboard.down("w");
      await expectVelocity(page, backend, { vx: 1, vy: 0, wz: 0 });
      const turn = stick(page, "TURN (Q/E)").locator(".touch-none");
      await turn.scrollIntoViewIfNeeded();
      const bounds = (await turn.boundingBox())!;
      await page.mouse.move(bounds.x + bounds.width * 0.85, bounds.y + bounds.height / 2);
      await page.mouse.down();
      await expectVelocity(page, backend, { vx: 1, vy: 0, wz: 0.7 });
      await expect(displayedInput(page, "MOVE (W/A/S/D)")).toHaveText("0.00, 1.00");
      await expect(displayedInput(page, "TURN (Q/E)")).toHaveText("0.70, 0.00");
      await page.mouse.up();
      await expectVelocity(page, backend, { vx: 1, vy: 0, wz: 0 });
      await expect(displayedInput(page, "MOVE (W/A/S/D)")).toHaveText("0.00, 1.00");
      await expect(displayedInput(page, "TURN (Q/E)")).toHaveText("0.00, 0.00");
      await page.keyboard.up("w");
      await expectVelocity(page, backend, { vx: 0, vy: 0, wz: 0 });
    } finally {
      await page.mouse.up();
      await page.keyboard.up("q");
      await page.keyboard.up("w");
    }
  });

  test(`${backend} clears every input source on blur and E-stop${backend === "Physics Simulation" ? " and Pause" : ""}`, async ({
    page,
  }) => {
    await openBackend(page, backend);
    const resetKinds =
      backend === "Physics Simulation" ? ["blur", "estop", "pause"] : ["blur", "estop"];
    try {
      for (const reset of resetKinds) {
        await holdForward(page);
        await page.keyboard.down("q");
        await expectVelocity(page, backend, { vx: 0.7, vy: 0, wz: -1 });
        if (reset === "blur") {
          // Exercise the real focus-loss listener without OS-specific window switching.
          await page.evaluate(() => window.dispatchEvent(new Event("blur")));
        } else {
          // Keyboard activation leaves the mouse pressed on the MOVE joystick.
          const button = page.getByRole("button", {
            name: reset === "estop" ? "EMERGENCY STOP" : "Pause",
            exact: true,
          });
          await button.focus();
          await button.press("Enter");
        }
        await expect(displayedInput(page, "MOVE (W/A/S/D)")).toHaveText("0.00, 0.00");
        await expect(displayedInput(page, "TURN (Q/E)")).toHaveText("0.00, 0.00");
        await page.mouse.up();
        await page.keyboard.up("q");
        if (reset === "estop")
          await page.getByRole("button", { name: "RELEASE E-STOP", exact: true }).click();
        if (backend === "Physics Simulation")
          await page.getByRole("button", { name: "Resume", exact: true }).click();
        // Release/Resume updates the backend before the next telemetry render
        // re-enables driving. Wait for the actual control to accept fresh input.
        await expect(stick(page, "MOVE (W/A/S/D)").locator(".touch-none")).not.toHaveClass(
          /pointer-events-none/,
        );
        await expectVelocity(page, backend, { vx: 0, vy: 0, wz: 0 });

        // A new event recomputes all sources: an uncleared joystick would return here.
        await page.keyboard.down("e");
        await expectVelocity(page, backend, { vx: 0, vy: 0, wz: 1 });
        await expect(displayedInput(page, "MOVE (W/A/S/D)")).toHaveText("0.00, 0.00");
        await page.keyboard.up("e");
        await expectVelocity(page, backend, { vx: 0, vy: 0, wz: 0 });
      }
    } finally {
      await page.mouse.up();
      await page.keyboard.up("q");
      await page.keyboard.up("e");
    }
  });
}
