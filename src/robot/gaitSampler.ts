// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import recorded from "./data/officialGait.json" with { type: "json" };

type Vec3 = [number, number, number];

export interface GaitProfile {
  command: number[];
  jointCoefficients: number[][];
  bodyCoefficients: number[][];
  meanVelocity: number[];
  contacts: number[][];
}

export interface GaitSample {
  /** Actual joint positions fitted from the logs, in radians. */
  angles: Record<string, number>;
  height: number;
  roll: number;
  pitch: number;
  /** Body-local forward/left speed and CCW yaw rate, in SI units. */
  velocity: Vec3;
  contacts: [boolean, boolean];
}

export const GAIT_PERIOD_SECONDS = recorded.periodSeconds;
const profiles = new Map<string, GaitProfile>(
  recorded.profiles.map((profile) => [profile.command.join(","), profile]),
);

/** Pure trigonometric animation. No model, worker, inference or physics imports. */
export function sampleOfficialGait(phase: number, command: readonly number[]): GaitSample {
  const theta = Number.isFinite(phase)
    ? ((phase % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    : 0;
  const basis = [1];
  for (let harmonic = 1; harmonic <= recorded.harmonics; harmonic++) {
    basis.push(Math.cos(harmonic * theta), Math.sin(harmonic * theta));
  }
  const axes = [0, 1, 2].map((axis) => {
    const input = command[axis];
    const value = Number.isFinite(input) ? Math.max(-1, Math.min(1, input)) : 0;
    const lower = value < 0 ? -1 : 0;
    return { lower, fraction: value - lower };
  });
  const angles = Object.fromEntries(recorded.jointNames.map((name) => [name, 0]));
  const body = [0, 0, 0];
  const velocity: Vec3 = [0, 0, 0];
  const contactProbability = [0, 0];
  const frame = (theta / (2 * Math.PI)) * recorded.phaseSamples;
  const frame0 = Math.floor(frame) % recorded.phaseSamples;
  const frame1 = (frame0 + 1) % recorded.phaseSamples;
  const fraction = frame - Math.floor(frame);
  const evaluate = (coefficients: readonly number[]) =>
    coefficients.reduce((sum, coefficient, i) => sum + coefficient * basis[i], 0);

  // Interpolate within the command cube: convex weights avoid overshooting the
  // measured profiles and keep combined joystick directions continuous.
  for (let corner = 0; corner < 8; corner++) {
    let weight = 1;
    const key = axes
      .map(({ lower, fraction }, axis) => {
        const upper = (corner >> axis) & 1;
        weight *= upper ? fraction : 1 - fraction;
        return lower + upper;
      })
      .join(",");
    if (weight === 0) continue;
    const profile = profiles.get(key);
    if (!profile) throw new Error(`Missing recorded gait profile: ${key}`);
    recorded.jointNames.forEach((name, i) => {
      angles[name] += weight * evaluate(profile.jointCoefficients[i]);
    });
    for (let axis = 0; axis < 3; axis++) {
      body[axis] += weight * evaluate(profile.bodyCoefficients[axis]);
      velocity[axis] += weight * profile.meanVelocity[axis];
    }
    for (let foot = 0; foot < 2; foot++) {
      const contact =
        profile.contacts[frame0][foot] * (1 - fraction) + profile.contacts[frame1][foot] * fraction;
      contactProbability[foot] += weight * contact;
    }
  }
  return {
    angles,
    height: body[0],
    roll: body[1],
    pitch: body[2],
    velocity,
    contacts: [contactProbability[0] >= 0.5, contactProbability[1] >= 0.5],
  };
}

/** ZYX orientation in the URDF/MuJoCo Z-up basis, returned as wxyz. */
export function gaitQuaternion(
  roll: number,
  pitch: number,
  yaw: number,
): [number, number, number, number] {
  const cr = Math.cos(roll / 2),
    sr = Math.sin(roll / 2);
  const cp = Math.cos(pitch / 2),
    sp = Math.sin(pitch / 2);
  const cy = Math.cos(yaw / 2),
    sy = Math.sin(yaw / 2);
  return [
    cr * cp * cy + sr * sp * sy,
    sr * cp * cy - cr * sp * sy,
    cr * sp * cy + sr * cp * sy,
    cr * cp * sy - sr * sp * cy,
  ];
}
