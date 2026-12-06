// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { Vector3 } from "three";

export type CameraPreset = "front" | "side" | "top" | "iso";

const DIRECTIONS: Record<CameraPreset, Vector3> = {
  front: new Vector3(0, 0, 1),
  side: new Vector3(1, 0, 0),
  // Stay just off the pole so OrbitControls retains a defined azimuth.
  top: new Vector3(0, 1, 0.001).normalize(),
  iso: new Vector3(0.7, 0.5, 0.7).normalize(),
};

/** Change direction without changing the user's zoom or orbit target. */
export function applyCameraPreset(position: Vector3, target: Vector3, preset: CameraPreset) {
  const distance = position.distanceTo(target);
  position.copy(target).addScaledVector(DIRECTIONS[preset], distance);
}
