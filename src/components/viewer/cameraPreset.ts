// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { Vector3 } from "three";

// Keep mutable Three.js vectors inside the camera implementation.
const definitions = {
  front: { key: "1", label: "F", direction: new Vector3(0, 0, 1) },
  side: { key: "3", label: "S", direction: new Vector3(1, 0, 0) },
  // Stay just off the pole so OrbitControls retains a defined azimuth.
  top: { key: "7", label: "T", direction: new Vector3(0, 1, 0.001).normalize() },
  iso: { key: "5", label: "I", direction: new Vector3(0.7, 0.5, 0.7).normalize() },
} as const;

export type CameraPreset = keyof typeof definitions;
export const CAMERA_PRESETS = (Object.keys(definitions) as CameraPreset[]).map((name) => {
  const { key, label } = definitions[name];
  return { name, key, label } as const;
});

/** Change direction without changing the user's zoom or orbit target. */
export function applyCameraPreset(position: Vector3, target: Vector3, preset: CameraPreset) {
  const distance = position.distanceTo(target);
  position.copy(target).addScaledVector(definitions[preset].direction, distance);
}
