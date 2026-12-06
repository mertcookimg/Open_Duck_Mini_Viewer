// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { Quaternion, Vector3, type Object3D } from "three";

const inverseBody = new Quaternion();
const bodyDirection = new Vector3();
const DEG = 180 / Math.PI;

/** Convert a cursor direction to the robot's X-forward, Z-up joint frame. */
export function lookAnglesInRobotFrame(
  worldDirection: Vector3,
  robot: Object3D,
): { yaw_deg: number; pitch_deg: number } {
  robot.getWorldQuaternion(inverseBody).invert();
  bodyDirection.copy(worldDirection).applyQuaternion(inverseBody);
  return {
    yaw_deg: Math.atan2(bodyDirection.y, bodyDirection.x) * DEG,
    pitch_deg: Math.atan2(bodyDirection.z, Math.hypot(bodyDirection.x, bodyDirection.y)) * DEG,
  };
}
