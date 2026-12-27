// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { driveAxis } from "../robot/velocity.ts";
import type { PolicyManifest } from "./protocol";

interface ObservationState {
  gyro: ArrayLike<number>;
  accelerometer: ArrayLike<number>;
  positions: ArrayLike<number>;
  velocities: ArrayLike<number>;
  contacts: [boolean, boolean];
}

/** The pinned official policy's observation/action contract, in SI units. */
export class WalkingPolicy {
  private readonly config: PolicyManifest;
  readonly commands = new Float64Array(7);
  readonly targets: Float64Array;
  private readonly maxDelta: number;
  private actions: Float64Array[];
  private phase = 0;

  constructor(config: PolicyManifest) {
    this.config = config;
    this.maxDelta = config.maxMotorVelocity * config.timestep * config.decimation;
    this.targets = Float64Array.from(config.defaultTargets);
    this.actions = Array.from({ length: 3 }, () => new Float64Array(config.jointNames.length));
  }

  reset(): void {
    this.commands.fill(0);
    this.targets.set(this.config.defaultTargets);
    this.actions.forEach((action) => action.fill(0));
    this.phase = 0;
  }

  setVelocity(vx: number, vy: number, wz: number): void {
    const inputs = [vx, vy, wz];
    for (let i = 0; i < 3; i++) {
      // Existing controls use +right and +clockwise; the policy uses +left/+CCW.
      const direction = i === 0 ? 1 : -1;
      this.commands[i] = driveAxis(inputs[i]) * this.config.commandLimits[i] * direction;
    }
  }

  observe(state: ObservationState): Float32Array {
    const config = this.config;
    // Official simulation advances phase after the ten physics substeps.
    this.phase = (this.phase + 1) % config.phasePeriod;
    const phase = (this.phase / config.phasePeriod) * 2 * Math.PI;
    const values = [
      ...Array.from(state.gyro),
      ...Array.from(state.accelerometer, (v, i) => v + config.accelerometerBias[i]),
      ...this.commands,
      ...Array.from(state.positions, (v, i) => v - config.defaultTargets[i]),
      ...Array.from(state.velocities, (v) => v * config.jointVelocityScale),
      ...this.actions[0],
      ...this.actions[1],
      ...this.actions[2],
      ...this.targets,
      ...state.contacts.map(Number),
      Math.cos(phase),
      Math.sin(phase),
    ];
    if (values.length !== config.observationSize || values.some((v) => !Number.isFinite(v))) {
      throw new Error("Invalid policy observation; reset the simulation.");
    }
    return Float32Array.from(values);
  }

  /** Every controller shares the same per-tick speed limit, in radians. */
  setTarget(index: number, desired: number, from = this.targets[index]): void {
    this.targets[index] = Math.max(from - this.maxDelta, Math.min(from + this.maxDelta, desired));
  }

  acceptAction(action: ArrayLike<number>): Float64Array {
    const config = this.config;
    if (
      action.length !== this.targets.length ||
      Array.from(action).some((v) => !Number.isFinite(v))
    ) {
      throw new Error("The walking model returned invalid joint actions.");
    }
    this.actions[2].set(this.actions[1]);
    this.actions[1].set(this.actions[0]);
    this.actions[0].set(action);
    for (let i = 0; i < this.targets.length; i++) {
      this.setTarget(i, config.defaultTargets[i] + action[i] * config.actionScale);
    }
    return this.targets;
  }
}
