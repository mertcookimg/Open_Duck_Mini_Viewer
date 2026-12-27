// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { Gaze } from "../robot/gaze.ts";
import { JOINTS_BY_NAME } from "../robot/joints.ts";
import { sampleMotion, type MotionName } from "../robot/motions.ts";
import { hasVelocityInput } from "../robot/velocity.ts";
import { WalkingPolicy } from "./policy.ts";
import type { PolicyManifest } from "./protocol";

const DEG = 180 / Math.PI;
const ANTENNAS = ["left_antenna", "right_antenna"] as const;

interface EntryPose {
  positions: number[]; // Actuated joints, radians.
  antennas: readonly number[]; // Decorative CAD joints, degrees.
}

type ControlMode =
  | { kind: "policy" }
  | { kind: "motion"; name: MotionName; start: number; entry: EntryPose }
  | { kind: "pose"; overrides: Record<string, number>; entry: EntryPose };

function boundedPose(overrides: Record<string, number>) {
  const result: Record<string, number> = {};
  for (const [name, angle] of Object.entries(overrides)) {
    if (!Object.hasOwn(JOINTS_BY_NAME, name) || !Number.isFinite(angle)) continue;
    const { min_deg, max_deg } = JOINTS_BY_NAME[name];
    result[name] = Math.max(min_deg, Math.min(max_deg, angle));
  }
  return result;
}

/** Motor targets are independent of MuJoCo memory and the ONNX runtime. */
export class MotorController {
  readonly policy: WalkingPolicy;
  readonly gaze = new Gaze();
  private readonly config: PolicyManifest;
  private readonly readPositions: () => number[];
  private mode: ControlMode = { kind: "policy" };
  private antennas: readonly number[] = [0, 0];

  constructor(config: PolicyManifest, readPositions: () => number[]) {
    this.config = config;
    this.policy = new WalkingPolicy(config);
    this.readPositions = readPositions;
  }

  reset(): void {
    this.mode = { kind: "policy" };
    this.policy.reset();
    this.antennas = [0, 0];
    this.gaze.reset();
  }

  private get moving() {
    const [vx, vy, wz] = this.policy.commands;
    // The dead zone has already been applied before scaling to physical units.
    return vx !== 0 || vy !== 0 || wz !== 0;
  }

  private capturePose(): EntryPose {
    const positions = this.readPositions();
    this.policy.targets.set(positions);
    return { positions, antennas: this.antennas };
  }

  startMotion(name: MotionName, time: number): boolean {
    if (this.moving) return false;
    this.mode = { kind: "motion", name, start: time, entry: this.capturePose() };
    return true;
  }

  private resumePolicy(): void {
    // Resume from the measured pose, even after a fall. Preserve active gaze.
    this.mode = { kind: "policy" };
    this.policy.reset();
    this.policy.targets.set(this.readPositions());
    this.antennas = [0, 0];
  }

  /** Returns true when the motor targets have been reseeded. */
  setVelocity(vx: number, vy: number, wz: number): boolean {
    const resume = this.mode.kind !== "policy" && hasVelocityInput(vx, vy, wz);
    if (resume) this.resumePolicy();
    this.policy.setVelocity(vx, vy, wz);
    return resume;
  }

  setPoseOverrides(overrides: Record<string, number> | null): void {
    if (overrides === null) {
      if (this.mode.kind === "pose") this.resumePolicy();
      return;
    }
    // Repeated edits keep the same reference for untouched joints.
    const entry = this.mode.kind === "pose" ? this.mode.entry : this.capturePose();
    this.policy.setVelocity(0, 0, 0);
    this.mode = { kind: "pose", entry, overrides: boundedPose(overrides) };
  }

  async advance(time: number, infer: () => Promise<Float32Array>): Promise<void> {
    const mode = this.mode;
    const { jointNames, timestep, decimation } = this.config;
    const previous = this.policy.targets.slice();
    switch (mode.kind) {
      case "policy":
        this.policy.acceptAction(await infer());
        break;
      case "pose": {
        const { entry, overrides } = mode;
        jointNames.forEach((name, i) => {
          const degrees = overrides[name];
          this.policy.setTarget(i, degrees === undefined ? entry.positions[i] : degrees / DEG);
        });
        this.antennas = ANTENNAS.map((name, i) => overrides[name] ?? entry.antennas[i]);
        break;
      }
      case "motion": {
        const { entry } = mode;
        const { pose, weight } = sampleMotion(mode.name, time - mode.start);
        jointNames.forEach((name, i) => {
          const target = entry.positions[i] * (1 - weight) + ((pose[name] ?? 0) / DEG) * weight;
          this.policy.setTarget(i, target);
        });
        this.antennas = ANTENNAS.map(
          (name, i) => entry.antennas[i] * (1 - weight) + (pose[name] ?? 0) * weight,
        );
        break;
      }
    }

    const gaze = this.gaze.advance(timestep * decimation);
    if (!gaze) return;
    jointNames.forEach((name, i) => {
      const degrees = gaze.angles[name];
      if (degrees === undefined || (mode.kind === "pose" && mode.overrides[name] !== undefined))
        return;
      const target = this.policy.targets[i] * (1 - gaze.weight) + (degrees / DEG) * gaze.weight;
      // Gaze and the base controller share one speed budget for this tick.
      this.policy.setTarget(i, target, previous[i]);
    });
  }

  snapshot() {
    const mode = this.mode;
    const positions = this.readPositions();
    return {
      controller: mode.kind,
      motion: mode.kind === "motion" ? mode.name : null,
      poseOverrides: mode.kind === "pose" ? { ...mode.overrides } : null,
      moving: this.moving,
      joints: [
        ...this.config.jointNames.map((name, i) => ({
          name,
          angle_deg: positions[i] * DEG,
          target_deg: this.policy.targets[i] * DEG,
          temperature_c: null,
        })),
        ...ANTENNAS.map((name, i) => ({
          name,
          angle_deg: this.antennas[i],
          target_deg: this.antennas[i],
          temperature_c: null,
        })),
      ],
    };
  }
}
