// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Box3, Mesh, Object3D } from "three";

/** Register only rendered CAD foot meshes, never collisions or debug helpers. */
export function isFootVisualMesh(mesh: Mesh, linkName: string | null): boolean {
  if (!mesh.isMesh || (linkName !== "foot_assembly" && linkName !== "foot_assembly_2")) {
    return false;
  }
  let visual = false;
  for (let parent: Object3D | null = mesh; parent; parent = parent.parent) {
    const urdf = parent as Object3D & { isURDFCollider?: boolean; isURDFVisual?: boolean };
    if (urdf.isURDFCollider) return false;
    if (urdf.isURDFVisual) visual = true;
  }
  return visual;
}

/**
 * Keep a lightweight gait's visible feet above the floor. This is only a
 * vertical presentation correction; the caller must never apply it to physics.
 */
export function liftAnimationFeetAboveFloor(root: Object3D, footMeshes: readonly Mesh[]): number {
  let lowest = Infinity;
  for (const mesh of footMeshes) {
    let visible = true;
    for (let parent: Object3D | null = mesh; parent; parent = parent.parent) {
      if (!parent.visible) {
        visible = false;
        break;
      }
    }
    if (!visible) continue;
    const positions = mesh.geometry.getAttribute("position");
    if (!positions) continue;
    mesh.updateWorldMatrix(true, false);
    const e = mesh.matrixWorld.elements;
    // A transformed bounding box can include corners outside the actual foot.
    // Scan real vertices so pitched feet are not lifted by empty box corners.
    for (let i = 0; i < positions.count; i++) {
      const y =
        e[1] * positions.getX(i) + e[5] * positions.getY(i) + e[9] * positions.getZ(i) + e[13];
      if (y < lowest) lowest = y;
    }
  }
  if (!Number.isFinite(lowest) || lowest >= 0) return 0;
  const lift = -lowest;
  root.position.y += lift;
  return lift;
}

/** Align a Z-up URDF after the current frame's parent transforms are applied. */
export function alignUrdfToFloor(
  robot: Object3D,
  bounds: Box3,
  handoff?: { height: number; progress: number },
): void {
  // Box3 updates descendants, but does not refresh ancestors. In particular,
  // a removed gait-root height must not survive in the parent's matrixWorld.
  robot.updateWorldMatrix(true, false);
  bounds.setFromObject(robot);
  if (bounds.isEmpty() || !Number.isFinite(bounds.min.y)) return;

  // The fixed Z-up group maps local Z to world Y; account for any IMU tilt
  // when converting the world-space height correction back to local space.
  const worldYPerLocalZ = robot.parent?.matrixWorld.elements[9] ?? 0;
  if (Math.abs(worldYPerLocalZ) < 1e-6) return;
  const targetHeight = robot.position.z - bounds.min.y / worldYPerLocalZ;
  if (handoff) {
    // Briefly ease between the recorded root height and the CAD floor height
    // when a gait stops; an explicit gait/physics pose never calls this path.
    const t = Math.max(0, Math.min(1, handoff.progress));
    const weight = t * t * (3 - 2 * t);
    robot.position.z = handoff.height + (targetHeight - handoff.height) * weight;
  } else {
    robot.position.z = targetHeight;
  }
}
