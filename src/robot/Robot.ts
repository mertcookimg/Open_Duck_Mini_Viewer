// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type {
  Battery,
  Command,
  Imu,
  JointState,
  Odom,
  RobotMode,
  SystemStat,
  Telemetry,
} from "../types";
import { HOME_POSE, JOINT_NAMES } from "./joints.ts";
import { MOTIONS } from "./motions.ts";
import {
  GAIT_PERIOD_SECONDS,
  gaitQuaternion,
  sampleOfficialGait,
  type GaitSample,
} from "./gaitSampler.ts";

// Animation still integrates the body position directly, using recorded mean
// speeds instead of contact forces. Keep the original inspection arena bound.
export const ARENA_HALF_M = 1.8;
const DEG = 180 / Math.PI;

interface AnimationOptions {
  /** Monotonic seconds. Injected clocks keep offline checks deterministic. */
  nowSeconds?: () => number;
  random?: () => number;
}

export class Robot {
  private readonly nowSeconds: () => number;
  private readonly random: () => number;
  private readonly t0: number;
  private mode: RobotMode = "idle";
  private vx = 0;
  private vy = 0;
  private wz = 0;
  private estop = false;
  private batteryPct = 92;
  private motionName: string | null = null;
  private motionStart = 0;
  private lastOutput: Record<string, number> = Object.fromEntries(JOINT_NAMES.map((n) => [n, 0]));
  private motionBlendFrom: Record<string, number> = {};
  // Gaze ("look") state — the head tracks a yaw/pitch target with critically
  // damped-ish smoothing. `lookWeight` fades the gaze in/out so enabling or
  // releasing it never snaps the head.
  private lookTarget: { yaw: number; pitch: number } | null = null;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookWeight = 0;
  // Odometry — velocity commands integrate into an actual position/heading
  // so the duck walks around the arena instead of marching in place.
  private odomX = 0;
  private odomY = 0;
  private odomYawDeg = 0;
  private lastTickS: number;
  // The official controller has a fixed 0.54 s period. Smooth command/profile
  // changes without resetting phase, including diagonal joystick inputs.
  private gaitPhase = 0;
  private gaitBlend = 0;
  private gaitCommand = [0, 0, 0];
  private lastTelemetry: Telemetry;

  constructor({
    nowSeconds = () => performance.now() / 1000,
    random = Math.random,
  }: AnimationOptions = {}) {
    this.nowSeconds = nowSeconds;
    this.random = random;
    this.t0 = this.lastTickS = nowSeconds();
    this.lastTelemetry = this.updateTelemetry(this.t0, 0);
  }

  applyCommand(cmd: Command): void {
    if (cmd.kind === "reset_odom") {
      this.odomX = this.odomY = this.odomYawDeg = 0;
      if (this.lastTelemetry) {
        const previous = this.lastTelemetry;
        this.lastTelemetry = {
          ...previous,
          odom: { x_m: 0, y_m: 0, yaw_deg: 0 },
          imu: { ...previous.imu, yaw_deg: 0 },
          animationPose: previous.animationPose
            ? {
                position: [0, 0, previous.animationPose.position[2]],
                quaternion: gaitQuaternion(
                  previous.imu.roll_deg / DEG,
                  previous.imu.pitch_deg / DEG,
                  0,
                ),
              }
            : undefined,
        };
      }
      return;
    }
    if (cmd.kind === "estop") {
      this.estop = cmd.engage;
      if (cmd.engage) {
        this.mode = "estop";
        this.vx = this.vy = this.wz = 0;
        this.motionName = null;
        this.lookTarget = null;
      } else {
        this.mode = "idle";
        this.lastTickS = this.nowSeconds();
      }
      this.lastTelemetry = { ...this.lastTelemetry, mode: this.mode, motion: this.motionName };
      return;
    }
    if (this.estop) return;

    if (cmd.kind === "look") {
      this.lookTarget = cmd.target
        ? {
            yaw: Math.max(-70, Math.min(70, cmd.target.yaw_deg)),
            pitch: Math.max(-25, Math.min(30, cmd.target.pitch_deg)),
          }
        : null;
      return;
    }

    if (cmd.kind === "velocity") {
      const bounded = (v: number) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
      this.vx = bounded(cmd.vx);
      this.vy = bounded(cmd.vy);
      this.wz = bounded(cmd.wz);
      const moving = Math.abs(this.vx) + Math.abs(this.vy) + Math.abs(this.wz) > 0.05;
      this.mode = moving ? "walking" : "standing";
      this.motionName = null;
      this.lastTelemetry = { ...this.lastTelemetry, mode: this.mode, motion: null };
      return;
    }

    if (cmd.kind === "motion") {
      this.vx = this.vy = this.wz = 0;
      this.gaitBlend = 0;
      this.gaitCommand.fill(0);
      this.motionName = cmd.name;
      this.motionStart = this.nowSeconds();
      this.motionBlendFrom = { ...this.lastOutput };
      this.mode = "standing";
      this.lastTelemetry = { ...this.lastTelemetry, mode: this.mode, motion: this.motionName };
      return;
    }
  }

  /** Advance once per animation tick. Reading snapshots never drives the clock. */
  advance(now = this.nowSeconds()): void {
    if (!Number.isFinite(now) || now <= this.lastTickS) return;
    // Cap missed/background time so returning to a tab cannot teleport the duck.
    const dt = Math.min(now - this.lastTickS, 0.1);
    this.lastTickS = now;
    if (!this.estop) this.lastTelemetry = this.updateTelemetry(now, dt);
  }

  /** A cached snapshot, safe to read repeatedly for rendering or logging. */
  readTelemetry(): Telemetry {
    return this.lastTelemetry;
  }

  private updateTelemetry(now: number, dt: number): Telemetry {
    const t = now - this.t0;

    const speed = Math.sqrt(this.vx * this.vx + this.vy * this.vy);
    const walking = this.mode === "walking";

    // Integrate odometry from the recorded gait using elapsed animation time.
    const blendStep = 1 - Math.exp(-dt / 0.12);
    this.gaitBlend += ((walking ? 1 : 0) - this.gaitBlend) * blendStep;
    if (!walking && this.gaitBlend < 0.001) this.gaitBlend = 0;
    const command = walking ? [this.vx, this.vy, this.wz] : [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      this.gaitCommand[axis] += (command[axis] - this.gaitCommand[axis]) * blendStep;
    }
    if (this.gaitBlend > 0) {
      this.gaitPhase = (this.gaitPhase + (2 * Math.PI * dt) / GAIT_PERIOD_SECONDS) % (2 * Math.PI);
    }
    const gait = this.gaitBlend > 0 ? sampleOfficialGait(this.gaitPhase, this.gaitCommand) : null;
    if (walking && dt > 0) {
      const yawRad = (this.odomYawDeg * Math.PI) / 180;
      const cos = Math.cos(yawRad);
      const sin = Math.sin(yawRad);
      const [vx, vy, wz] = gait?.velocity ?? [0, 0, 0];
      this.odomX += (vx * cos - vy * sin) * this.gaitBlend * dt;
      this.odomY += (vx * sin + vy * cos) * this.gaitBlend * dt;
      this.odomYawDeg += wz * DEG * this.gaitBlend * dt;
      this.odomYawDeg = ((((this.odomYawDeg + 180) % 360) + 360) % 360) - 180;
      this.odomX = Math.max(-ARENA_HALF_M, Math.min(ARENA_HALF_M, this.odomX));
      this.odomY = Math.max(-ARENA_HALF_M, Math.min(ARENA_HALF_M, this.odomY));
    }

    const motion = this.motionName && !walking ? MOTIONS[this.motionName] : undefined;
    let motionPose: Record<string, number> = {};
    let motionBlend = 0;
    if (motion) {
      const elapsed = now - this.motionStart;
      const blendIn = Math.max(motion.blend_in_s, 1e-3);
      motionBlend = Math.min(1, Math.max(0, elapsed / blendIn));
      motionPose = motion.sample(elapsed);
    }

    // Frame-rate-independent smoothing, calibrated to 0.18 at 30 Hz.
    const lookSmooth = 1 - Math.pow(1 - 0.18, dt * 30);
    if (this.lookTarget) {
      this.lookYaw += (this.lookTarget.yaw - this.lookYaw) * lookSmooth;
      this.lookPitch += (this.lookTarget.pitch - this.lookPitch) * lookSmooth;
      this.lookWeight += (1 - this.lookWeight) * lookSmooth;
    } else {
      this.lookWeight -= this.lookWeight * lookSmooth;
    }

    const joints: JointState[] = [];
    for (const name of JOINT_NAMES) {
      const gaitAngle = this.gaitAngle(name, t, gait);
      let angle: number;
      if (motion) {
        const fromVal = this.motionBlendFrom[name] ?? gaitAngle;
        const target = motionPose[name] ?? 0;
        angle = fromVal * (1 - motionBlend) + target * motionBlend;
      } else {
        angle = gaitAngle;
      }
      // Gaze layers on top of whatever the gait / motion decided for the
      // head. Pitch is split across the neck and head joints the same way
      // the bow motion does.
      if (this.lookWeight > 0.001) {
        const w = this.lookWeight;
        if (name === "head_yaw") angle = angle * (1 - w) + this.lookYaw * w;
        else if (name === "neck_pitch") angle = angle * (1 - w) + this.lookPitch * 0.4 * w;
        else if (name === "head_pitch") angle = angle * (1 - w) + this.lookPitch * 0.6 * w;
      }
      this.lastOutput[name] = angle;
      joints.push({
        name,
        angle_deg: angle,
        target_deg: angle,
        temperature_c: 38 + (this.random() - 0.5) * 0.8,
      });
    }

    const roll = (gait?.roll ?? 0) * this.gaitBlend;
    const pitch = (gait?.pitch ?? 0) * this.gaitBlend;
    const imu: Imu = {
      roll_deg: roll * DEG,
      pitch_deg: pitch * DEG,
      yaw_deg: this.odomYawDeg,
      accel_g: [
        (this.random() - 0.5) * 0.1,
        (this.random() - 0.5) * 0.1,
        1.0 + (this.random() - 0.5) * 0.04,
      ],
      gyro_dps: [
        dt > 0 && this.lastTelemetry ? (roll * DEG - this.lastTelemetry.imu.roll_deg) / dt : 0,
        dt > 0 && this.lastTelemetry ? (pitch * DEG - this.lastTelemetry.imu.pitch_deg) / dt : 0,
        walking ? (gait?.velocity[2] ?? 0) * DEG * this.gaitBlend : 0,
      ],
    };

    const drain = 0.05 + 0.15 * speed;
    this.batteryPct = Math.max(5, this.batteryPct - drain * dt);
    const battery: Battery = {
      voltage_v: 3.5 + 0.7 * (this.batteryPct / 100),
      percent: this.batteryPct,
      current_a: 0.4 + 0.6 * speed,
    };

    const system: SystemStat = {
      cpu_percent: 18 + 30 * speed + (this.random() - 0.5) * 4,
      mem_percent: 42 + (this.random() - 0.5) * 3,
      temp_c: 48 + 4 * speed + (this.random() - 0.5) * 1,
    };

    const feet: [boolean, boolean] = gait && this.gaitBlend > 0.5 ? gait.contacts : [true, true];

    const odom: Odom = { x_m: this.odomX, y_m: this.odomY, yaw_deg: this.odomYawDeg };

    const telemetry: Telemetry = {
      t,
      mode: this.mode,
      joints,
      imu,
      battery,
      system,
      feet,
      motion: this.motionName,
      odom,
      animationPose:
        gait && !motion
          ? {
              position: [this.odomX, this.odomY, 0.15 + (gait.height - 0.15) * this.gaitBlend],
              quaternion: gaitQuaternion(roll, pitch, this.odomYawDeg / DEG),
            }
          : undefined,
    };
    return telemetry;
  }

  // ---- internal -----------------------------------------------------------
  private gaitAngle(name: string, t: number, gait: GaitSample | null): number {
    const home = HOME_POSE[name] ?? 0;
    const side = name.startsWith("right_") ? -1 : 1;
    // Preserve the idle antenna animation; the logged walking model holds
    // antennas fixed. All controlled joints use the observed periodic curves.
    if (name.includes("antenna")) return home + side * 15 * Math.sin(2 * t) * (1 - this.gaitBlend);
    const measured = gait?.angles[name];
    return measured === undefined ? home : home + (measured * DEG - home) * this.gaitBlend;
  }
}

/** Single shared robot instance. One owner of command + telemetry state. */
export const robot = new Robot();
