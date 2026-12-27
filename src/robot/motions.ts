// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { HOME_POSE, JOINT_NAMES, type JointName } from "./joints.ts";

export interface Keyframe {
  t: number; // seconds since motion start
  pose: Record<string, number>; // joint name → target angle (deg)
}

export interface Motion {
  name: MotionName;
  keyframes: Keyframe[];
  loop: boolean;
  blend_in_s: number;
  duration: number;
  sample(t: number): Record<string, number>;
}

interface MotionSpec {
  keyframes: Keyframe[];
  loop?: boolean;
  blend_in_s: number;
}

function sampleKeyframes(keyframes: Keyframe[], time: number): Record<string, number> {
  const last = keyframes.at(-1);
  if (!last) return {};
  if (time <= keyframes[0].t) return { ...keyframes[0].pose };
  if (time >= last.t) return { ...last.pose };

  const next = keyframes.findIndex((frame) => frame.t >= time);
  if (next < 1) return { ...last.pose };
  const a = keyframes[next - 1];
  const b = keyframes[next];
  const fraction = (time - a.t) / (b.t - a.t);
  const result: Record<string, number> = {};
  // Each keyframe starts at HOME_POSE, so the joint set is constant.
  for (const joint of JOINT_NAMES) {
    result[joint] = a.pose[joint] * (1 - fraction) + b.pose[joint] * fraction;
  }
  return result;
}

function makeMotion(name: MotionName, { keyframes, loop = false, blend_in_s }: MotionSpec): Motion {
  const duration = keyframes.at(-1)?.t ?? 0;
  return {
    name,
    keyframes,
    loop,
    blend_in_s,
    duration,
    sample(t) {
      const time = loop && duration > 0 ? t - Math.floor(t / duration) * duration : t;
      return sampleKeyframes(keyframes, time);
    },
  };
}

/** Backends blend from different entry poses but follow the same timeline. */
export function sampleMotion(name: MotionName, elapsed: number) {
  const motion = MOTIONS[name];
  const weight = Math.max(0, Math.min(1, elapsed / Math.max(motion.blend_in_s, 1e-3)));
  return { pose: motion.sample(elapsed), weight };
}

const pose = (changes: Partial<Record<JointName, number>>) => ({ ...HOME_POSE, ...changes });

const BOW = pose({
  neck_pitch: -10,
  head_pitch: -5,
});

const STAND_STRAIGHT = pose({
  left_hip_pitch: 0,
  right_hip_pitch: 0,
  left_knee: 0,
  right_knee: 0,
  left_ankle: 0,
  right_ankle: 0,
});

const BANG_DOWN = pose({
  neck_pitch: -18,
  head_pitch: -35,
});
const BANG_UP = pose({
  neck_pitch: 10,
  head_pitch: 20,
});

const WAVE_A = pose({
  head_yaw: 30,
  left_antenna: 60,
  right_antenna: -60,
});
const WAVE_B = pose({
  head_yaw: -30,
  left_antenna: -60,
  right_antenna: 60,
});

// Dance: knee-bounce groove with alternating hip sway, head swing and
// antenna flair. Angles stay well inside the joint limits in joints.ts.
const DANCE_DOWN = pose({
  left_hip_pitch: -42,
  right_hip_pitch: 42,
  left_knee: 88,
  right_knee: 88,
  left_ankle: -52,
  right_ankle: -52,
  neck_pitch: -8,
  head_pitch: -10,
  left_antenna: 0,
  right_antenna: 0,
});
const DANCE_LEFT = pose({
  left_hip_roll: 12,
  right_hip_roll: 5,
  left_knee: 70,
  right_knee: 86,
  left_ankle: -40,
  right_ankle: -50,
  neck_pitch: 5,
  head_yaw: 28,
  head_roll: -14,
  left_antenna: 55,
  right_antenna: -55,
});
const DANCE_RIGHT = pose({
  left_hip_roll: -5,
  right_hip_roll: -12,
  left_knee: 86,
  right_knee: 70,
  left_ankle: -50,
  right_ankle: -40,
  neck_pitch: 5,
  head_yaw: -28,
  head_roll: 14,
  left_antenna: -55,
  right_antenna: 55,
});

// The controls follow the registry's insertion order.
const specs = {
  stand: {
    keyframes: [{ t: 0, pose: STAND_STRAIGHT }],
    blend_in_s: 1.0,
  },
  home: {
    keyframes: [{ t: 0, pose: HOME_POSE }],
    blend_in_s: 1.5,
  },
  bow: {
    keyframes: [
      { t: 0, pose: HOME_POSE },
      { t: 0.5, pose: BOW },
      { t: 1.2, pose: BOW },
      { t: 1.8, pose: HOME_POSE },
    ],
    blend_in_s: 0.3,
  },
  wave: {
    keyframes: [
      { t: 0, pose: HOME_POSE },
      { t: 0.25, pose: WAVE_A },
      { t: 0.5, pose: WAVE_B },
      { t: 0.75, pose: WAVE_A },
      { t: 1, pose: WAVE_B },
      { t: 1.5, pose: HOME_POSE },
    ],
    blend_in_s: 0.25,
  },
  headbang: {
    keyframes: [
      { t: 0, pose: BANG_UP },
      { t: 0.2, pose: BANG_DOWN },
      { t: 0.4, pose: BANG_UP },
    ],
    loop: true,
    blend_in_s: 0.3,
  },
  dance: {
    keyframes: [
      { t: 0, pose: DANCE_DOWN },
      { t: 0.35, pose: DANCE_LEFT },
      { t: 0.7, pose: DANCE_DOWN },
      { t: 1.05, pose: DANCE_RIGHT },
      { t: 1.4, pose: DANCE_DOWN },
    ],
    loop: true,
    blend_in_s: 0.3,
  },
} satisfies Record<string, MotionSpec>;

export type MotionName = keyof typeof specs;
export const MOTION_NAMES = Object.keys(specs) as readonly MotionName[];
export const MOTIONS = Object.fromEntries(
  MOTION_NAMES.map((name) => [name, makeMotion(name, specs[name])]),
) as Record<MotionName, Motion>;
