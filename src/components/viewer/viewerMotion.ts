// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import * as THREE from "three";
import type { BasePose } from "../../types";
import type { RobotRig } from "./robotRig";
import type { RobotMeshes } from "./robotMeshes";
import type { ViewerState, VisualState } from "./types";
import { D2R } from "./config.ts";
import { alignUrdfToFloor, liftAnimationFeetAboveFloor } from "./floorAlignment.ts";
import { FootprintTrail } from "./footprints.ts";
import { applyPhysicsPose } from "./physicsPose.ts";

const FLOOR_HANDOFF_S = 0.15;
const FOOT_LATERAL_M = 0.045;

/** Inspection can replace a baked animation but never the physical root. */
function rootPose(state: ViewerState) {
  return state.basePose ?? (state.explode === 0 && !state.animate ? state.animationPose : null);
}

function yawOf(pose: BasePose) {
  const [w, x, y, z] = pose.quaternion;
  return Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
}

/** One scene's transform hierarchy, floor handoff, walking grid and foot trail. */
export function createViewerMotion(scene: THREE.Scene, follow: (x: number, z: number) => boolean) {
  const origin = new THREE.Group();
  const tilt = new THREE.Group();
  const zUp = new THREE.Group();
  zUp.rotation.x = -Math.PI / 2;
  tilt.add(zUp);
  origin.add(tilt);
  scene.add(origin);

  const grid = new THREE.GridHelper(4, 40, 0x334155, 0x1e293b);
  scene.add(grid);
  const trail = new FootprintTrail(scene);
  let prevFeet: [boolean, boolean] = [true, true];
  let lastTime: number | undefined;
  let wasPhysics = false;

  /** Observe even stationary telemetry so a simulation reset clears old prints. */
  function observeClock(state: VisualState) {
    const physics = !!state.basePose;
    const time = physics ? state.simulationTime : undefined;
    const reset = time !== undefined && lastTime !== undefined && time < lastTime;
    lastTime = time;
    if (!reset && wasPhysics === physics) return false;
    trail.clear();
    prevFeet = state.feet ?? [true, true];
    if (!physics) grid.position.set(0, 0, 0);
    wasPhysics = physics;
    return true;
  }

  function walk(state: VisualState, pose: BasePose | null | undefined, now: number) {
    const { feet, basePose, odom, footPositions } = state;
    let yaw: number;
    if (pose) {
      applyPhysicsPose(origin, pose);
      // Recenter in whole metres so the 0.1 m grid lines stay world-aligned.
      if (basePose)
        grid.position.set(Math.round(origin.position.x), 0, Math.round(origin.position.z));
      yaw = yawOf(pose);
    } else if (odom) {
      yaw = odom.yaw_deg * D2R;
      origin.position.set(odom.x_m, 0, -odom.y_m);
      origin.rotation.set(0, yaw, 0);
    } else {
      return;
    }
    const { x, z } = origin.position;
    const moved = follow(x, z);
    if (!feet) return;
    if (basePose || moved) {
      for (let i = 0; i < 2; i++) {
        if (!feet[i] || prevFeet[i]) continue;
        if (basePose) {
          const contact = footPositions?.[i];
          if (contact) trail.drop(contact[0], -contact[1], yaw, now);
        } else {
          const lateral = i === 0 ? FOOT_LATERAL_M : -FOOT_LATERAL_M;
          trail.drop(x - Math.sin(yaw) * lateral, z - Math.cos(yaw) * lateral, yaw, now);
        }
      }
    }
    prevFeet = feet;
  }

  const floorBox = new THREE.Box3();
  let droppedToFloor = false;
  let hadRootPose = false;
  let handoff: { height: number; start: number } | null = null;

  function attach(robot: THREE.Object3D, state: ViewerState) {
    zUp.add(robot);
    const pose = rootPose(state);
    if (pose) {
      applyPhysicsPose(origin, pose);
      tilt.quaternion.identity();
    }
  }

  function prepareFit(robot: THREE.Object3D, state: ViewerState) {
    robot.updateWorldMatrix(true, false);
    floorBox.setFromObject(robot);
    if (!Number.isFinite(floorBox.min.z) || floorBox.isEmpty()) return false;
    if (!droppedToFloor && !rootPose(state)) {
      alignUrdfToFloor(robot, floorBox);
      droppedToFloor = true;
    }
    return true;
  }

  function switchRoot(
    robot: THREE.Object3D | undefined,
    active: boolean,
    inspecting: boolean,
    now: number,
  ) {
    if (hadRootPose === active) return;
    hadRootPose = active;
    origin.quaternion.identity();
    tilt.quaternion.identity();
    if (active) {
      handoff = null;
      robot?.position.set(0, 0, 0);
    } else {
      // Preserve the last displayed root height, including gait foot clearance.
      const height = origin.position.y;
      origin.position.y = 0;
      robot?.position.set(0, 0, height);
      handoff = inspecting || !robot ? null : { height, start: now };
      droppedToFloor = true;
    }
  }

  function applyFrame(
    state: ViewerState,
    rig: RobotRig | null,
    meshes: RobotMeshes,
    factor: number,
    now: number,
  ) {
    const inspecting = factor > 0 && state.lockPose;
    const pose = rootPose(state);
    const robot = rig?.robot;
    switchRoot(robot, !!pose, inspecting, now);
    rig?.articulate(state.joints, inspecting, !!pose, !!state.basePose);
    meshes.explode(factor);
    if (pose) robot?.position.set(0, 0, 0);
    const imu = pose || inspecting ? null : state.imu;
    tilt.rotation.set((imu?.pitch_deg ?? 0) * D2R * 0.3, 0, (imu?.roll_deg ?? 0) * D2R * 0.3);
    walk(state, pose, now);
    trail.update(now);

    // Measure only after this frame's tilt and odometry are current.
    if (robot && pose && !state.basePose) {
      liftAnimationFeetAboveFloor(origin, meshes.feet);
    } else if (robot && !pose && droppedToFloor && !inspecting) {
      const progress = handoff ? (now - handoff.start) / FLOOR_HANDOFF_S : 1;
      alignUrdfToFloor(robot, floorBox, handoff ? { height: handoff.height, progress } : undefined);
      if (progress >= 1) handoff = null;
    }
    return (handoff !== null && !inspecting) || trail.hasVisiblePrints();
  }

  return {
    origin,
    tilt,
    attach,
    prepareFit,
    observeClock,
    applyFrame,
    dispose: () => trail.dispose(),
  };
}
