// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command, Telemetry } from "../types";
import { SimulationRobot } from "../simulation/SimulationRobot.ts";
import { robot as animation } from "./Robot.ts";

export type BackendKind = "animation" | "physics";

/** Both backends publish snapshots; the physics clock never depends on UI polling. */
class RobotBackend {
  private physics: SimulationRobot | null = null;
  private estop = false;

  getBackend(): BackendKind {
    return this.physics ? "physics" : "animation";
  }

  /** Read command availability without advancing Animation's telemetry clock. */
  getControlState() {
    return {
      backend: this.getBackend(),
      estop: this.estop,
      simulation: this.physics?.readTelemetry().simulation,
    };
  }

  async setBackend(kind: BackendKind): Promise<void> {
    if (kind === this.getBackend() && this.physics?.readTelemetry().simulation?.state !== "error") {
      return;
    }
    this.physics?.dispose();
    this.physics = null;
    animation.applyCommand({ kind: "velocity", vx: 0, vy: 0, wz: 0 });
    animation.applyCommand({ kind: "look", target: null });
    if (kind === "animation") return;
    const physics = new SimulationRobot(animation.readTelemetry());
    this.physics = physics;
    try {
      const ready = physics.initialize();
      if (this.estop) physics.applyCommand({ kind: "estop", engage: true });
      await ready;
    } catch (error) {
      // Replaced workers can reject after a switch or a retry. Only the
      // currently selected worker can report a startup failure.
      if (this.physics === physics) throw error;
    }
  }

  applyCommand(command: Command): void {
    if (command.kind === "estop") {
      this.estop = command.engage;
      animation.applyCommand(command);
      this.physics?.applyCommand(command);
      return;
    }
    (this.physics ?? animation).applyCommand(command);
  }

  readTelemetry(): Telemetry {
    const telemetry = (this.physics ?? animation).readTelemetry();
    return this.estop && telemetry.mode !== "estop" ? { ...telemetry, mode: "estop" } : telemetry;
  }

  /** The UI advances Animation explicitly; physical time belongs to the worker. */
  advance(): void {
    if (!this.physics) animation.advance();
  }
}

export const robot = new RobotBackend();
