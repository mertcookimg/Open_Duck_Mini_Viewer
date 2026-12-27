// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Quaternion,
  Scene,
  Texture,
  Vector3,
} from "three";
import { applyPhysicsPose } from "./physicsPose.ts";
import { lookAnglesInRobotFrame } from "./lookTarget.ts";
import { CameraFollow } from "./cameraFollow.ts";
import { applyCameraPreset, CAMERA_PRESETS } from "./cameraPreset.ts";
import { VisualFrameTracker } from "./visualFrame.ts";
import { FootprintTrail } from "./footprints.ts";
import { createSceneDisposer } from "./sceneDisposal.ts";
import {
  alignUrdfToFloor,
  isFootVisualMesh,
  liftAnimationFeetAboveFloor,
} from "./floorAlignment.ts";

function close(actual, expected) {
  assert.ok(actual.distanceTo(expected) < 1e-12, `${actual.toArray()} != ${expected.toArray()}`);
}

test("camera presets preserve zoom and repeated selections preserve position", () => {
  const target = new Vector3(2, 0.2, -5);
  const position = new Vector3(4, 1.1, -3);
  const distance = position.distanceTo(target);
  assert.equal(new Set(CAMERA_PRESETS.map(({ key }) => key)).size, CAMERA_PRESETS.length);
  assert.deepEqual(
    CAMERA_PRESETS.map(({ label, key }) => label + key),
    ["F1", "S3", "T7", "I5"],
  );
  for (const { name: preset } of CAMERA_PRESETS) {
    applyCameraPreset(position, target, preset);
    const first = position.clone();
    for (let i = 0; i < 30; i++) applyCameraPreset(position, target, preset);
    close(position, first);
    assert.ok(Math.abs(position.distanceTo(target) - distance) < 1e-12);
  }
  close(target, new Vector3(2, 0.2, -5));
});

test("visual frame tracking ignores telemetry-only changes and detects every pose input", () => {
  const frame = {
    joints: [{ name: "head_yaw", angle_deg: 10, target_deg: 20 }],
    imu: { roll_deg: 0, pitch_deg: 0, yaw_deg: 0 },
    odom: { x_m: 0, y_m: 0, yaw_deg: 0 },
    feet: [true, true],
    basePose: { position: [0, 0, 0.3], quaternion: [1, 0, 0, 0] },
    animationPose: null,
    footPositions: [
      [0, 0.05, 0],
      [0, -0.05, 0],
    ],
  };
  const tracker = new VisualFrameTracker();
  assert.equal(tracker.hasChanged(frame), true);
  assert.equal(tracker.hasChanged(structuredClone(frame)), false);
  frame.joints[0].target_deg = 30;
  frame.joints[0].temperature_c = 40;
  frame.imu.yaw_deg = 20; // Scene heading comes from odometry/root pose.
  frame.simulationTime = 3;
  assert.equal(tracker.hasChanged(frame), false);
  for (const change of [
    () => frame.joints[0].angle_deg++,
    () => (frame.joints[0].name = "head_pitch"),
    () => frame.imu.roll_deg++,
    () => frame.imu.pitch_deg++,
    () => frame.odom.x_m++,
    () => frame.odom.y_m++,
    () => frame.odom.yaw_deg++,
    () => (frame.feet[1] = false),
    () => frame.basePose.position[2]++,
    () => (frame.basePose.quaternion[3] = 0.1),
    () => (frame.footPositions[1][1] = -0.06),
    () => (frame.animationPose = structuredClone(frame.basePose)),
    () => (frame.basePose = null),
    () => (frame.joints = []),
  ]) {
    change();
    assert.equal(tracker.hasChanged(frame), true);
    assert.equal(tracker.hasChanged(frame), false);
  }
});

test("footprints keep frames active through their final fade and stop after clearing", () => {
  const trail = new FootprintTrail(new Scene());
  assert.equal(trail.hasVisiblePrints(), false);
  trail.drop(0, 0, 0, 0);
  trail.update(6.9);
  assert.equal(trail.hasVisiblePrints(), true);
  trail.update(7);
  assert.equal(trail.hasVisiblePrints(), false);
  trail.drop(0, 0, 0, 8);
  assert.equal(trail.hasVisiblePrints(), true);
  trail.clear();
  assert.equal(trail.hasVisiblePrints(), false);
  trail.dispose();
});

test("camera reset follows the displaced robot and a fresh fit does not double its offset", () => {
  const camera = new PerspectiveCamera();
  const robotPosition = new Vector3(2, 0, -3);
  camera.position.copy(robotPosition).add(new Vector3(1, 0.7, 1));
  const controls = {
    target: robotPosition.clone().add(new Vector3(0, 0.2, 0)),
    target0: robotPosition.clone().add(new Vector3(0, 0.2, 0)),
    position0: camera.position.clone(),
    update() {},
  };
  const follow = new CameraFollow();
  follow.rebase(robotPosition.x, robotPosition.z);
  const fittedPosition = camera.position.clone();
  assert.equal(follow.update(camera, controls, 2, -3), false);
  close(camera.position, fittedPosition);

  // The user zooms before the duck walks. Follow preserves that view, but
  // resetting should recover the fitted orbit around the duck's new position.
  camera.position.add(new Vector3(0.4, 0.2, 0.3));
  assert.equal(follow.update(camera, controls, 5, 1), true);
  close(camera.position, fittedPosition.clone().add(new Vector3(3.4, 0.2, 4.3)));
  camera.position.copy(controls.position0);
  controls.target.copy(controls.target0);
  close(camera.position, new Vector3(6, 0.7, 2));
  close(controls.target, new Vector3(5, 0.2, 1));
});

test("scene teardown releases shared resources once and catches meshes loaded after unmount", () => {
  const scene = new Group();
  const texture = new Texture();
  const material = new MeshBasicMaterial({ map: texture });
  const geometry = new BoxGeometry();
  scene.add(new Mesh(geometry, material), new Mesh(geometry, [material, material]));
  const releases = { geometry: 0, material: 0, texture: 0, lateGeometry: 0 };
  geometry.addEventListener("dispose", () => releases.geometry++);
  material.addEventListener("dispose", () => releases.material++);
  texture.addEventListener("dispose", () => releases.texture++);
  const dispose = createSceneDisposer();
  dispose(scene);
  const lateGeometry = new BoxGeometry();
  lateGeometry.addEventListener("dispose", () => releases.lateGeometry++);
  scene.add(new Mesh(lateGeometry, material));
  dispose(scene);
  assert.deepEqual(releases, { geometry: 1, material: 1, texture: 1, lateGeometry: 1 });
});

function makeRig() {
  const base = new Group();
  const cad = new Group();
  cad.rotation.x = -Math.PI / 2;
  base.add(cad);
  return { base, cad };
}

test("MuJoCo base height and world axes survive the existing URDF Z-up group", () => {
  const { base, cad } = makeRig();
  applyPhysicsPose(base, { position: [1, 2, 0.15], quaternion: [1, 0, 0, 0] });
  close(cad.localToWorld(new Vector3()), new Vector3(1, 0.15, -2));
  close(cad.localToWorld(new Vector3(1, 0, 0)), new Vector3(2, 0.15, -2));
  close(cad.localToWorld(new Vector3(0, 0, 1)), new Vector3(1, 1.15, -2));
});

test("positive MuJoCo yaw points the robot toward negative scene Z", () => {
  const { base, cad } = makeRig();
  const h = Math.SQRT1_2;
  applyPhysicsPose(base, { position: [0, 0, 0], quaternion: [h, 0, 0, h] });
  close(cad.localToWorld(new Vector3(1, 0, 0)), new Vector3(0, 0, -1));
});

test("compound roll/pitch/yaw is a basis change, without a second CAD rotation", () => {
  const { base, cad } = makeRig();
  const q = new Quaternion().setFromEuler(new Euler(0.7, -0.4, 1.2, "ZYX"));
  const position = [0.5, -0.2, 0.17];
  applyPhysicsPose(base, { position, quaternion: [q.w, q.x, q.y, q.z] });
  const point = new Vector3(0.12, 0.03, -0.08);
  const mjWorld = point
    .clone()
    .applyQuaternion(q)
    .add(new Vector3(...position));
  close(cad.localToWorld(point), new Vector3(mjWorld.x, mjWorld.z, -mjWorld.y));
});

test("gaze yaw and pitch stay in the robot frame after turning or falling", () => {
  const { base, cad } = makeRig();
  const yaw = 0.6;
  const pitch = -0.2;
  const localDirection = new Vector3(
    Math.cos(pitch) * Math.cos(yaw),
    Math.cos(pitch) * Math.sin(yaw),
    Math.sin(pitch),
  );
  for (const attitude of [new Euler(), new Euler(1.7, -0.4, 2.1, "ZYX")]) {
    const q = new Quaternion().setFromEuler(attitude);
    applyPhysicsPose(base, { position: [0.8, -0.3, 0.15], quaternion: [q.w, q.x, q.y, q.z] });
    const worldDirection = cad
      .localToWorld(localDirection.clone())
      .sub(cad.getWorldPosition(new Vector3()));
    const target = lookAnglesInRobotFrame(worldDirection, cad);
    assert.ok(Math.abs(target.yaw_deg - (yaw * 180) / Math.PI) < 1e-10);
    assert.ok(Math.abs(target.pitch_deg - (pitch * 180) / Math.PI) < 1e-10);
  }
});

function makeFloorRig() {
  const scene = new Group();
  const body = new Group();
  const tilt = new Group();
  const zUp = new Group();
  const robot = new Group();
  zUp.rotation.x = -Math.PI / 2;
  scene.add(body);
  body.add(tilt);
  tilt.add(zUp);
  zUp.add(robot);
  const foot = new Mesh(new BoxGeometry(0.08, 0.04, 0.02), new MeshBasicMaterial());
  foot.position.z = -0.14;
  robot.add(foot);
  return { scene, body, tilt, robot, foot };
}

test("stopping a gait aligns the floor on the first frame after removing root height", () => {
  const { scene, body, robot, foot } = makeFloorRig();
  body.position.y = 0.15;
  scene.updateMatrixWorld(true);

  // The gait root disappears. Its cached matrixWorld still contains 0.15 m,
  // just as it does between setting React telemetry and the next render.
  body.position.y = 0;
  robot.position.set(0, 0, 0);
  const bounds = new Box3();
  alignUrdfToFloor(robot, bounds);
  const firstHeight = robot.position.z;
  scene.updateMatrixWorld(true);
  assert.ok(Math.abs(bounds.setFromObject(robot).min.y) < 1e-12);
  assert.ok(Math.abs(firstHeight - 0.15) < 1e-8);

  // A second render must not correct a one-frame body drop.
  alignUrdfToFloor(robot, bounds);
  assert.ok(Math.abs(robot.position.z - firstHeight) < 1e-12);
  foot.geometry.dispose();
  foot.material.dispose();
});

test("floor alignment uses the current parent tilt rather than the previous render", () => {
  const { scene, body, tilt, robot, foot } = makeFloorRig();
  body.position.y = 0.15;
  scene.updateMatrixWorld(true);
  body.position.y = 0;
  body.rotation.y = 0.8;
  tilt.rotation.set(0.12, 0, -0.08);
  const bounds = new Box3();
  alignUrdfToFloor(robot, bounds);
  scene.updateMatrixWorld(true);
  assert.ok(Math.abs(bounds.setFromObject(robot).min.y) < 1e-12);
  foot.geometry.dispose();
  foot.material.dispose();
});

test("gait height hands off smoothly to a different idle CAD floor height", () => {
  const { scene, body, robot, foot } = makeFloorRig();
  // This idle pose needs a 0.168 m root, but the gait ends at 0.15 m.
  foot.position.z = -0.158;
  body.position.y = 0.15;
  scene.updateMatrixWorld(true);
  body.position.y = 0;
  robot.position.z = 0.15;
  const bounds = new Box3();
  for (const [progress, expectedHeight] of [
    [0, 0.15],
    [0.5, 0.159],
    [1, 0.168],
  ]) {
    alignUrdfToFloor(robot, bounds, { height: 0.15, progress });
    assert.ok(Math.abs(robot.position.z - expectedHeight) < 1e-8);
    scene.updateMatrixWorld(true);
  }
  assert.ok(Math.abs(bounds.setFromObject(robot).min.y) < 1e-12);
  foot.geometry.dispose();
  foot.material.dispose();
});

test("gait clearance lifts tilted feet without changing horizontal pose or joints", () => {
  const { scene, body, tilt, robot, foot } = makeFloorRig();
  body.position.set(0.4, 0.12, -0.3);
  body.rotation.y = 0.7;
  tilt.rotation.set(0.12, 0, -0.08);
  foot.updateWorldMatrix(true, false);
  const before = new Box3().setFromObject(foot, true).min.y;
  const orientation = body.quaternion.clone();
  const footPosition = foot.position.clone();
  assert.ok(before < 0);
  const lift = liftAnimationFeetAboveFloor(body, [foot]);
  scene.updateMatrixWorld(true);
  assert.ok(Math.abs(lift + before) < 1e-12);
  assert.ok(Math.abs(new Box3().setFromObject(foot, true).min.y) < 1e-12);
  assert.equal(body.position.x, 0.4);
  assert.equal(body.position.z, -0.3);
  assert.ok(body.quaternion.equals(orientation));
  close(foot.position, footPosition);
  close(robot.position, new Vector3());
  foot.geometry.dispose();
  foot.material.dispose();
});

test("airborne triangular feet are not lifted by empty bounding-box corners", () => {
  const root = new Group();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
  const foot = new Mesh(geometry, new MeshBasicMaterial());
  root.add(foot);
  root.position.y = 0.8;
  root.rotation.z = (5 * Math.PI) / 4;
  root.updateMatrixWorld(true);
  assert.ok(new Box3().setFromObject(foot).min.y < 0);
  assert.ok(new Box3().setFromObject(foot, true).min.y > 0);
  assert.equal(liftAnimationFeetAboveFloor(root, [foot]), 0);
  assert.equal(root.position.y, 0.8);
  geometry.dispose();
  foot.material.dispose();
});

test("foot registration excludes collision/helper meshes and clearance ignores invisible visuals", () => {
  const root = new Group();
  const link = new Group();
  link.name = "foot_assembly";
  root.add(link);
  const geometry = new BoxGeometry(0.02, 0.02, 0.02);
  const material = new MeshBasicMaterial();
  const add = (kind, height) => {
    const parent = new Group();
    if (kind === "visual") parent.isURDFVisual = true;
    if (kind === "collision") parent.isURDFCollider = true;
    link.add(parent);
    const mesh = new Mesh(geometry, material);
    mesh.position.y = height;
    parent.add(mesh);
    return mesh;
  };
  const visible = add("visual", 0.1);
  const hidden = add("visual", -1);
  hidden.parent.visible = false;
  const collision = add("collision", -2);
  const helper = add("helper", -3);
  assert.equal(isFootVisualMesh(visible, link.name), true);
  assert.equal(isFootVisualMesh(hidden, link.name), true);
  assert.equal(isFootVisualMesh(collision, link.name), false);
  assert.equal(isFootVisualMesh(helper, link.name), false);
  assert.equal(isFootVisualMesh(visible, "trunk_assembly"), false);
  const registered = [visible, hidden, collision, helper].filter((mesh) =>
    isFootVisualMesh(mesh, link.name),
  );
  assert.equal(liftAnimationFeetAboveFloor(root, registered), 0);
  assert.equal(root.position.y, 0);
  geometry.dispose();
  material.dispose();
});

test("stopping after foot clearance preserves the lifted height without re-sinking", () => {
  const { scene, body, robot, foot } = makeFloorRig();
  foot.position.z = -0.158;
  body.position.y = 0.15;
  liftAnimationFeetAboveFloor(body, [foot]);
  const liftedHeight = body.position.y;
  assert.ok(Math.abs(liftedHeight - 0.168) < 1e-8);
  scene.updateMatrixWorld(true);

  // The viewer hands off the corrected display height, not the raw gait height.
  body.position.y = 0;
  robot.position.z = liftedHeight;
  const bounds = new Box3();
  for (const progress of [0, 0.5, 1]) {
    alignUrdfToFloor(robot, bounds, { height: liftedHeight, progress });
    scene.updateMatrixWorld(true);
    assert.ok(Math.abs(bounds.setFromObject(foot, true).min.y) < 1e-12);
  }
  foot.geometry.dispose();
  foot.material.dispose();
});
