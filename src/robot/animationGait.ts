// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { BasePose, Odom } from "../types";
import {
  GAIT_PERIOD_SECONDS,
  gaitQuaternion,
  sampleOfficialGait,
  type GaitSample,
} from "./gaitSampler.ts";
import { HOME_POSE, type JointName } from "./joints.ts";

export const ARENA_HALF_M = 1.8;
const DEG = 180 / Math.PI;
const REST_HEIGHT_M = 0.15;

export interface GaitFrame {
  sample: GaitSample | null;
  weight: number;
  odom: Odom;
  pose?: BasePose;
  rollDeg: number;
  pitchDeg: number;
  yawRate: number;
  feet: [boolean, boolean];
}

/** Rotate the recorded body-local velocity into the horizontal world plane. */
function integrateOdom(previous: Odom, sample: GaitSample, weight: number, dt: number): Odom {
  const yawRad = (previous.yaw_deg * Math.PI) / 180;
  const cos = Math.cos(yawRad);
  const sin = Math.sin(yawRad);
  const [vx, vy, wz] = sample.velocity;
  const x = previous.x_m + (vx * cos - vy * sin) * weight * dt;
  const y = previous.y_m + (vx * sin + vy * cos) * weight * dt;
  const yaw = previous.yaw_deg + wz * DEG * weight * dt;
  return {
    x_m: Math.max(-ARENA_HALF_M, Math.min(ARENA_HALF_M, x)),
    y_m: Math.max(-ARENA_HALF_M, Math.min(ARENA_HALF_M, y)),
    yaw_deg: ((((yaw + 180) % 360) + 360) % 360) - 180,
  };
}

/** Smooth velocity changes without restarting the recorded gait cycle. */
export class AnimationGait {
  private phase = 0;
  private weight = 0;
  private readonly filtered = [0, 0, 0];

  /** A motion blends from the last visible pose and takes over immediately. */
  clearBlend(): void {
    this.weight = 0;
    this.filtered.fill(0);
  }

  advance(
    dt: number,
    command: readonly [number, number, number] | null,
    previous: Odom,
  ): GaitFrame {
    const step = 1 - Math.exp(-dt / 0.12);
    this.weight += ((command ? 1 : 0) - this.weight) * step;
    if (!command && this.weight < 0.001) this.weight = 0;
    for (let axis = 0; axis < 3; axis++) {
      this.filtered[axis] += ((command?.[axis] ?? 0) - this.filtered[axis]) * step;
    }

    const weight = this.weight;
    if (weight > 0) {
      this.phase = (this.phase + (2 * Math.PI * dt) / GAIT_PERIOD_SECONDS) % (2 * Math.PI);
    }
    const sample = weight > 0 ? sampleOfficialGait(this.phase, this.filtered) : null;
    // Releasing the controls stops translation at once while the pose fades out.
    const odom = command && sample ? integrateOdom(previous, sample, weight, dt) : previous;
    const roll = (sample?.roll ?? 0) * weight;
    const pitch = (sample?.pitch ?? 0) * weight;
    return {
      sample,
      weight,
      odom,
      rollDeg: roll * DEG,
      pitchDeg: pitch * DEG,
      yawRate: command && sample ? sample.velocity[2] * DEG * weight : 0,
      feet: sample && weight > 0.5 ? sample.contacts : [true, true],
      pose: sample
        ? {
            position: [
              odom.x_m,
              odom.y_m,
              REST_HEIGHT_M + (sample.height - REST_HEIGHT_M) * weight,
            ],
            quaternion: gaitQuaternion(roll, pitch, odom.yaw_deg / DEG),
          }
        : undefined,
    };
  }
}

export function gaitAngle(name: JointName, t: number, { sample, weight }: GaitFrame): number {
  const home = HOME_POSE[name];
  // Decorative antennas swing at rest and hold still during recorded walking.
  if (name === "left_antenna" || name === "right_antenna") {
    const side = name === "right_antenna" ? -1 : 1;
    return home + side * 15 * Math.sin(2 * t) * (1 - weight);
  }
  const measured = sample?.angles[name];
  return measured === undefined ? home : home + (measured * DEG - home) * weight;
}
