// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { BasePose, Imu, JointState, Odom } from "../../types";

interface VisualState {
  joints: JointState[];
  imu?: Imu;
  odom?: Odom | null;
  feet?: [boolean, boolean] | null;
  basePose?: BasePose | null;
  animationPose?: BasePose | null;
  footPositions?: [[number, number, number], [number, number, number]] | null;
}

type Value = number | string | boolean | undefined;

/**
 * Compare the values used by the scene, not telemetry object identities.
 * Temperature, target angles and advancing timestamps do not alter the view.
 * Reuse the value buffer so an idle frame check does not allocate snapshots.
 */
export class VisualFrameTracker {
  private values: Value[] = [];
  private cursor = 0;
  private changed = false;

  private compare(value: Value): void {
    if (!Object.is(this.values[this.cursor], value)) this.changed = true;
    this.values[this.cursor++] = value;
  }

  private pose(pose: BasePose | null | undefined): void {
    this.compare(!!pose);
    if (!pose) return;
    for (const value of pose.position) this.compare(value);
    for (const value of pose.quaternion) this.compare(value);
  }

  hasChanged(state: VisualState): boolean {
    this.cursor = 0;
    this.changed = false;
    this.compare(state.joints.length);
    for (const joint of state.joints) {
      this.compare(joint.name);
      this.compare(joint.angle_deg);
    }
    this.compare(state.imu?.roll_deg);
    this.compare(state.imu?.pitch_deg);
    this.compare(state.odom?.x_m);
    this.compare(state.odom?.y_m);
    this.compare(state.odom?.yaw_deg);
    this.compare(state.feet?.[0]);
    this.compare(state.feet?.[1]);
    this.pose(state.basePose);
    this.pose(state.animationPose);
    this.compare(!!state.footPositions);
    if (state.footPositions) {
      for (const foot of state.footPositions) {
        for (const value of foot) this.compare(value);
      }
    }
    if (this.values.length !== this.cursor) this.changed = true;
    this.values.length = this.cursor;
    return this.changed;
  }
}
