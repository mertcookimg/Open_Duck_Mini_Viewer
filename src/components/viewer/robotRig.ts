// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import * as THREE from "three";
import type { URDFJoint, URDFRobot } from "urdf-loader";
import type { JointState } from "../../types";
import { D2R, RENDER_ORDER_HELPER } from "./config.ts";
import type { AxesState } from "./types";

export function createAxes(size: number) {
  const axes = new THREE.AxesHelper(size);
  (axes.material as THREE.Material).depthTest = false;
  axes.renderOrder = RENDER_ORDER_HELPER;
  axes.visible = false;
  return axes;
}

function addJointArrows(joints: URDFJoint[]) {
  const arrows: THREE.ArrowHelper[] = [];
  for (const joint of joints) {
    if (joint.jointType !== "revolute" && joint.jointType !== "continuous") continue;
    if (!joint.axis) continue;
    const arrow = new THREE.ArrowHelper(
      joint.axis.clone().normalize(),
      new THREE.Vector3(),
      0.05,
      0xfbbf24,
      0.018,
      0.014,
    );
    (arrow.line.material as THREE.Material).depthTest = false;
    (arrow.cone.material as THREE.Material).depthTest = false;
    arrow.renderOrder = RENDER_ORDER_HELPER;
    arrow.visible = false;
    // Rotation around the joint's own axis leaves the arrow direction unchanged.
    joint.add(arrow);
    arrows.push(arrow);
  }
  return arrows;
}

/** Compose MJCF head angles on URDFs that only provide a fixed neck link. */
function syntheticHead(robot: URDFRobot) {
  const names = ["neck_pitch", "head_pitch", "head_yaw", "head_roll"];
  if (names.every((name) => robot.joints[name])) return null;
  const link = robot.links.neck_pitch_assembly;
  if (!link) {
    console.warn("neck_pitch_assembly link not found; head will be static");
    return null;
  }
  const rest = link.quaternion.clone();
  const euler = new THREE.Euler(0, 0, 0, "ZYX");
  const delta = new THREE.Quaternion();
  return {
    link,
    apply(joints: JointState[], inspecting: boolean) {
      link.quaternion.copy(rest);
      if (inspecting) return;
      let neckPitch = 0,
        pitch = 0,
        yaw = 0,
        roll = 0;
      for (const joint of joints) {
        switch (joint.name) {
          case "neck_pitch":
            neckPitch = joint.angle_deg;
            break;
          case "head_pitch":
            pitch = joint.angle_deg;
            break;
          case "head_yaw":
            yaw = joint.angle_deg;
            break;
          case "head_roll":
            roll = joint.angle_deg;
            break;
        }
      }
      euler.set(roll * D2R, (neckPitch + pitch) * D2R, yaw * D2R, "ZYX");
      link.quaternion.multiply(delta.setFromEuler(euler));
    },
  };
}

/** Resolve joint handles and helper objects once per parsed robot. */
export function createRobotRig(robot: URDFRobot) {
  const handles = Object.values(robot.joints);
  const arrows = addJointArrows(handles);
  const bodyAxes = createAxes(0.12);
  robot.add(bodyAxes);
  const head = syntheticHead(robot);

  return {
    robot,
    head: head?.link ?? robot.links.head ?? robot,
    setAxes(axes: AxesState) {
      bodyAxes.visible = axes.body;
      for (const arrow of arrows) arrow.visible = axes.joint;
    },
    articulate(joints: JointState[], inspecting: boolean, hasRootPose: boolean, physics: boolean) {
      // Physical and baked gait angles can exceed the simulator's soft limits.
      for (const handle of handles) handle.ignoreLimits = hasRootPose;
      if (inspecting) {
        for (const handle of handles) handle.setJointValue(0);
      } else {
        if (physics) {
          // Older telemetry omits antennas; clear any decorative animation.
          robot.joints.left_antenna?.setJointValue(0);
          robot.joints.right_antenna?.setJointValue(0);
        }
        for (const joint of joints) {
          robot.joints[joint.name]?.setJointValue(joint.angle_deg * D2R);
        }
      }
      head?.apply(joints, inspecting);
    },
  };
}

export type RobotRig = ReturnType<typeof createRobotRig>;
