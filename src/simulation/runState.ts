// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command, LookTarget } from "../types";
import type { MotionName } from "../robot/motions";

/** E-stop freezes the clock and stays latched until explicitly released. */
export type RunState = "running" | "paused" | "estop";

/** Public telemetry shows an emergency stop as a paused clock with a latched mode. */
export function describeRunState(state: RunState, moving: boolean) {
  switch (state) {
    case "running":
      return { state, mode: moving ? "walking" : "standing" } as const;
    case "paused":
      return { state, mode: "idle" } as const;
    case "estop":
      return { state: "paused", mode: "estop" } as const;
  }
}

/** Only the operations needed at a control boundary, independent of WASM. */
export interface CommandTarget {
  setVelocity(vx: number, vy: number, wz: number): void;
  reset(): void;
  startMotion(name: MotionName): boolean;
  setPoseOverrides(overrides: Record<string, number> | null): void;
  setLook(target: LookTarget | null): void;
  resetOdom(): void;
}

/** Apply one command at a control boundary. Scheduling belongs to the worker. */
export function applyCommand(engine: CommandTarget, state: RunState, command: Command): RunState {
  switch (command.kind) {
    case "estop":
      engine.setVelocity(0, 0, 0);
      return command.engage ? "estop" : "paused";
    case "simulation_reset":
      engine.reset();
      return state === "estop" ? state : "running";
    case "simulation_pause": {
      if (state === "estop") return state;
      const next = command.paused ? "paused" : "running";
      if (next !== state) engine.setVelocity(0, 0, 0);
      return next;
    }
    case "motion":
      return state !== "estop" && engine.startMotion(command.name) ? "running" : state;
    case "pose_override":
      if (state === "estop") return state;
      engine.setPoseOverrides(command.overrides);
      return command.overrides === null ? state : "running";
    case "look":
      if (state !== "estop" || command.target === null) engine.setLook(command.target);
      return state;
    case "reset_odom":
      engine.resetOdom();
      return state;
    case "velocity":
      if (state === "running") engine.setVelocity(command.vx, command.vy, command.wz);
      return state;
  }
}
