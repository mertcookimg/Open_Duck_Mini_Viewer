// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Velocity } from "../types";
import { boundedAxis, driveAxis, hasVelocityInput } from "../robot/velocity.ts";

export const isMoving = (velocity: Velocity) =>
  hasVelocityInput(velocity.vx, velocity.vy, velocity.wz);

/** Each input source keeps its own state; releasing one never erases another. */
export function composeVelocity(
  keys: ReadonlySet<string>,
  move: { x: number; y: number },
  turn: number,
): Velocity {
  // Same-direction inputs saturate at full speed; opposing inputs cancel.
  return {
    vx: driveAxis(Number(keys.has("w")) - Number(keys.has("s")) + boundedAxis(move.y)),
    vy: driveAxis(Number(keys.has("d")) - Number(keys.has("a")) + boundedAxis(move.x)),
    wz: driveAxis(Number(keys.has("e")) - Number(keys.has("q")) + boundedAxis(turn)),
  };
}
