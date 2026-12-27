// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command, Imu, JointState, Odom, RobotMode, Telemetry } from "../types";
import { AnimationGait, gaitAngle, type GaitFrame } from "./animationGait.ts";
import { boundedAxis } from "./velocity.ts";
import { gaitQuaternion } from "./gaitSampler.ts";
import { Gaze } from "./gaze.ts";
import { JOINT_NAMES } from "./joints.ts";
import { sampleMotion, type MotionName } from "./motions.ts";

export { ARENA_HALF_M } from "./animationGait.ts";

const DEG = 180 / Math.PI;
const origin = (): Odom => ({ x_m: 0, y_m: 0, yaw_deg: 0 });

interface AnimationOptions {
  /** Monotonic seconds. Injected clocks keep offline checks deterministic. */
  nowSeconds?: () => number;
  random?: () => number;
}

interface ActiveMotion {
  name: MotionName;
  start: number;
  from: Record<string, number>;
}

/** Command and clock owner for the lightweight recorded animation. */
export class Robot {
  private readonly nowSeconds: () => number;
  private readonly random: () => number;
  private readonly t0: number;
  private readonly gait = new AnimationGait();
  private readonly gaze = new Gaze();
  private lastTickS: number;
  private lastTelemetry: Telemetry;
  private velocity: [number, number, number] = [0, 0, 0];
  private motion: ActiveMotion | null = null;

  constructor({
    nowSeconds = () => performance.now() / 1000,
    random = Math.random,
  }: AnimationOptions = {}) {
    this.nowSeconds = nowSeconds;
    this.random = random;
    this.t0 = this.lastTickS = nowSeconds();
    this.lastTelemetry = this.sampleFrame(this.t0, 0);
  }

  applyCommand(cmd: Command): void {
    if (cmd.kind === "reset_odom") {
      this.resetOdom();
      return;
    }
    if (cmd.kind === "estop") {
      if (cmd.engage) {
        this.velocity = [0, 0, 0];
        this.gaze.setTarget(null);
        this.setMode("estop", null);
      } else {
        this.lastTickS = this.nowSeconds();
        this.setMode("idle", this.motion);
      }
      return;
    }
    if (this.lastTelemetry.mode === "estop") return;

    switch (cmd.kind) {
      case "look":
        this.gaze.setTarget(cmd.target);
        break;
      case "velocity": {
        const vx = boundedAxis(cmd.vx);
        const vy = boundedAxis(cmd.vy);
        const wz = boundedAxis(cmd.wz);
        this.velocity = [vx, vy, wz];
        const moving = Math.abs(vx) + Math.abs(vy) + Math.abs(wz) > 0.05;
        this.setMode(moving ? "walking" : "standing", null);
        break;
      }
      case "motion":
        this.velocity = [0, 0, 0];
        this.gait.clearBlend();
        this.setMode("standing", {
          name: cmd.name,
          start: this.nowSeconds(),
          from: Object.fromEntries(this.lastTelemetry.joints.map((j) => [j.name, j.angle_deg])),
        });
        break;
      // Animation applies pose drafts in the UI and has no simulation clock.
      case "pose_override":
      case "simulation_pause":
      case "simulation_reset":
        return;
      default:
        cmd satisfies never;
    }
  }

  /** Publish command state immediately without advancing time or sampling sensors. */
  private setMode(mode: RobotMode, motion: ActiveMotion | null): void {
    this.motion = motion;
    this.lastTelemetry = { ...this.lastTelemetry, mode, motion: motion?.name ?? null };
  }

  private resetOdom(): void {
    const { imu, animationPose } = this.lastTelemetry;
    this.lastTelemetry = {
      ...this.lastTelemetry,
      odom: origin(),
      imu: { ...imu, yaw_deg: 0 },
      animationPose: animationPose
        ? {
            position: [0, 0, animationPose.position[2]],
            quaternion: gaitQuaternion(imu.roll_deg / DEG, imu.pitch_deg / DEG, 0),
          }
        : undefined,
    };
  }

  /** Advance once per animation tick. Reading snapshots never drives the clock. */
  advance(now = this.nowSeconds()): void {
    if (!Number.isFinite(now) || now <= this.lastTickS) return;
    // Cap missed/background time so returning to a tab cannot teleport the duck.
    const dt = Math.min(now - this.lastTickS, 0.1);
    this.lastTickS = now;
    if (this.lastTelemetry.mode !== "estop") {
      this.lastTelemetry = this.sampleFrame(now, dt, this.lastTelemetry);
    }
  }

  /** A cached snapshot, safe to read repeatedly for rendering or logging. */
  readTelemetry(): Telemetry {
    return this.lastTelemetry;
  }

  private sampleJoints(now: number, dt: number, gait: GaitFrame): JointState[] {
    const active = this.motion;
    const motion = active && sampleMotion(active.name, now - active.start);
    const gaze = this.gaze.advance(dt);
    return JOINT_NAMES.map((name) => {
      let angle =
        active && motion
          ? active.from[name] * (1 - motion.weight) + (motion.pose[name] ?? 0) * motion.weight
          : gaitAngle(name, now - this.t0, gait);
      const target = gaze?.angles[name];
      if (gaze && target !== undefined) angle = angle * (1 - gaze.weight) + target * gaze.weight;
      return {
        name,
        angle_deg: angle,
        target_deg: angle,
        temperature_c: 38 + (this.random() - 0.5) * 0.8,
      };
    });
  }

  private sampleImu(gait: GaitFrame, dt: number, previous?: Imu): Imu {
    return {
      roll_deg: gait.rollDeg,
      pitch_deg: gait.pitchDeg,
      yaw_deg: gait.odom.yaw_deg,
      accel_g: [
        (this.random() - 0.5) * 0.1,
        (this.random() - 0.5) * 0.1,
        1 + (this.random() - 0.5) * 0.04,
      ],
      gyro_dps: [
        dt > 0 && previous ? (gait.rollDeg - previous.roll_deg) / dt : 0,
        dt > 0 && previous ? (gait.pitchDeg - previous.pitch_deg) / dt : 0,
        gait.yawRate,
      ],
    };
  }

  private sampleFrame(now: number, dt: number, previous?: Telemetry): Telemetry {
    const mode = previous?.mode ?? "idle";
    const gait = this.gait.advance(
      dt,
      mode === "walking" ? this.velocity : null,
      previous?.odom ?? origin(),
    );
    const [vx, vy] = this.velocity;
    const speed = Math.sqrt(vx * vx + vy * vy);
    const drain = 0.05 + 0.15 * speed;
    const percent = Math.max(5, (previous?.battery?.percent ?? 92) - drain * dt);
    return {
      t: now - this.t0,
      mode,
      joints: this.sampleJoints(now, dt, gait),
      imu: this.sampleImu(gait, dt, previous?.imu),
      battery: {
        voltage_v: 3.5 + 0.7 * (percent / 100),
        percent,
        current_a: 0.4 + 0.6 * speed,
      },
      system: {
        cpu_percent: 18 + 30 * speed + (this.random() - 0.5) * 4,
        mem_percent: 42 + (this.random() - 0.5) * 3,
        temp_c: 48 + 4 * speed + (this.random() - 0.5),
      },
      feet: gait.feet,
      motion: this.motion?.name ?? null,
      odom: gait.odom,
      animationPose: gait.pose,
    };
  }
}

/** Single shared robot instance. One owner of command + telemetry state. */
export const robot = new Robot();
