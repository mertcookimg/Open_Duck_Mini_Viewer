// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

export interface Velocity {
  vx: number;
  vy: number;
  wz: number;
}

const bounded = (value: number) => (Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0);

/** Each input source keeps its own state; releasing one never erases another. */
export function composeVelocity(
  keys: ReadonlySet<string>,
  move: { x: number; y: number },
  turn: number,
): Velocity {
  // Same-direction inputs saturate at full speed; opposing inputs cancel.
  return {
    vx: bounded(Number(keys.has("w")) - Number(keys.has("s")) + bounded(move.y)),
    vy: bounded(Number(keys.has("d")) - Number(keys.has("a")) + bounded(move.x)),
    wz: bounded(Number(keys.has("e")) - Number(keys.has("q")) + bounded(turn)),
  };
}
