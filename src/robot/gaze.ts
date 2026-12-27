// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { LookTarget } from "../types";

interface GazeSample {
  weight: number;
  /** Joint targets in degrees, before blending with the active controller. */
  angles: Readonly<Record<string, number | undefined>>;
}

/** Each backend advances its own gaze with its own clock. */
export class Gaze {
  private target: LookTarget | null = null;
  private yaw = 0;
  private pitch = 0;
  private weight = 0;

  setTarget(target: LookTarget | null): void {
    this.target =
      target && Number.isFinite(target.yaw_deg) && Number.isFinite(target.pitch_deg)
        ? {
            yaw_deg: Math.max(-70, Math.min(70, target.yaw_deg)),
            pitch_deg: Math.max(-25, Math.min(30, target.pitch_deg)),
          }
        : null;
  }

  reset(): void {
    this.target = null;
    this.yaw = this.pitch = this.weight = 0;
  }

  advance(dt: number): GazeSample | null {
    // Frame-rate independent, calibrated to a response of 0.18 at 30 Hz.
    const smooth = 1 - Math.pow(1 - 0.18, dt * 30);
    if (this.target) {
      this.yaw += (this.target.yaw_deg - this.yaw) * smooth;
      this.pitch += (this.target.pitch_deg - this.pitch) * smooth;
      this.weight += (1 - this.weight) * smooth;
    } else {
      this.weight -= this.weight * smooth;
    }
    if (this.weight <= 0.001) return null;
    return {
      weight: this.weight,
      angles: {
        head_yaw: this.yaw,
        neck_pitch: this.pitch * 0.4,
        head_pitch: this.pitch * 0.6,
      },
    };
  }
}
