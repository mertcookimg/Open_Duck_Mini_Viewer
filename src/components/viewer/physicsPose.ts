// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Object3D } from "three";

/** The floating base in MuJoCo world coordinates: metres, Z-up, wxyz quaternion. */
export interface PhysicsPose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

/**
 * Convert a world pose to the viewer's Y-up basis. The URDF below this group
 * already has its own fixed Z-up conversion, so the rotation here is C R C⁻¹,
 * not C R (which would rotate the CAD twice).
 */
export function applyPhysicsPose(target: Object3D, pose: PhysicsPose): void {
  const [x, y, z] = pose.position;
  const [qw, qx, qy, qz] = pose.quaternion;
  target.position.set(x, z, -y);
  target.quaternion.set(qx, qz, -qy, qw).normalize();
}
