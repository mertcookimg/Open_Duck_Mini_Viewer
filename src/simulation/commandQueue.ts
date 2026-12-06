// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command } from "../types";

/** The same threshold used when movement releases a motion or a pose edit. */
export function hasVelocityInput(vx: number, vy: number, wz: number): boolean {
  return [vx, vy, wz].some((value) => Number.isFinite(value) && Math.abs(value) > 0.001);
}

function replacementKey(command: Command): string | null {
  switch (command.kind) {
    case "look":
      return "look";
    case "pose_override":
      return command.overrides === null ? "pose-release" : "pose-edit";
    case "velocity":
      return hasVelocityInput(command.vx, command.vy, command.wz) ? "drive" : "stop";
    default:
      return null;
  }
}

/**
 * Keep the newest value in an uninterrupted slider/pointer burst. Commands
 * that change controller or running state are ordered transitions, not values:
 * dropping a brief drive command would leave a motion playing after keyup.
 */
export function enqueueCommand(queue: Command[], command: Command): void {
  const previous = queue.at(-1);
  const key = replacementKey(command);
  if (previous && key !== null && key === replacementKey(previous))
    queue[queue.length - 1] = command;
  else queue.push(command);
}
