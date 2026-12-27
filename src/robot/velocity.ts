// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Apply the dead zone to normalized controls, before converting to m/s or rad/s.
const DEAD_ZONE = 0.001;

// Clamp individual sources before composition. Apply the dead zone only to
// the combined command, keeping gait interpolation continuous around zero.
export function boundedAxis(input: number): number {
  return Number.isFinite(input) ? Math.max(-1, Math.min(1, input)) : 0;
}

export function driveAxis(value: number): number {
  const bounded = boundedAxis(value);
  return Math.abs(bounded) <= DEAD_ZONE ? 0 : bounded;
}

export function hasVelocityInput(vx: number, vy: number, wz: number): boolean {
  return driveAxis(vx) !== 0 || driveAxis(vy) !== 0 || driveAxis(wz) !== 0;
}
