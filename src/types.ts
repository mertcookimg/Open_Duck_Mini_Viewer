// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { MotionName } from "./robot/motions";

export type RobotMode = "idle" | "standing" | "walking" | "error" | "estop";

export interface JointState {
  name: string;
  angle_deg: number;
  target_deg?: number | null;
  temperature_c?: number | null;
}

export interface Imu {
  roll_deg: number;
  pitch_deg: number;
  yaw_deg: number;
  accel_g: [number, number, number];
  gyro_dps: [number, number, number];
}

export interface Battery {
  voltage_v: number;
  percent: number;
  current_a: number;
}

export interface SystemStat {
  cpu_percent: number;
  mem_percent: number;
  temp_c: number;
}

/** Integrated body pose in the world frame (x forward, y left, yaw CCW). */
export interface Odom {
  x_m: number;
  y_m: number;
  yaw_deg: number;
}

/** MuJoCo world coordinates: metres, Z up; quaternion is [w, x, y, z]. */
export interface BasePose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface SimulationStatus {
  state: "loading" | "paused" | "running" | "error";
  /** All controllers advance physics; only policy control runs ONNX inference. */
  controller?: "policy" | "motion" | "pose";
  inferenceCount?: number;
  message?: string;
  realTimeFactor: number;
  inferenceMs: number;
  simTime: number;
}

export interface Telemetry {
  t: number;
  mode: RobotMode;
  joints: JointState[];
  imu: Imu;
  battery?: Battery | null;
  system?: SystemStat | null;
  feet?: [boolean, boolean] | null;
  /** Name of the motion currently driving the pose, if any. */
  motion?: MotionName | null;
  /** Active physical pose targets in degrees; null releases the pose editor. */
  poseOverrides?: Record<string, number> | null;
  /** Robot position and heading in the world frame. */
  odom?: Odom | null;
  basePose?: BasePose | null;
  /** Optional full root pose from baked animation curves, without physics. */
  animationPose?: BasePose | null;
  footPositions?: [[number, number, number], [number, number, number]] | null;
  simulation?: SimulationStatus;
}

export interface JointConfig {
  name: string;
  min_deg: number;
  max_deg: number;
  zero_offset_deg: number;
  in_urdf: boolean;
}

/** Normalized drive axes in [-1, 1]. Positive means forward, right and clockwise. */
export interface Velocity {
  vx: number;
  vy: number;
  wz: number;
}

/** Angles are degrees in the robot frame. A null command releases the target. */
export interface LookTarget {
  yaw_deg: number;
  pitch_deg: number;
}

export type Command =
  | { kind: "simulation_pause"; paused: boolean }
  | { kind: "simulation_reset" }
  | { kind: "pose_override"; overrides: Record<string, number> | null }
  | ({ kind: "velocity" } & Velocity)
  | { kind: "motion"; name: MotionName }
  // Gaze target in the robot's frame; null releases the gaze and lets the
  // gait / motion drive the head again.
  | { kind: "look"; target: LookTarget | null }
  // Re-zero the odometry origin (a software op on a real robot too, so it
  // stays legal even while e-stopped).
  | { kind: "reset_odom" }
  | { kind: "estop"; engage: boolean };
