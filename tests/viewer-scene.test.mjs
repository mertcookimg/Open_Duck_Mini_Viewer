// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector3 } from "three";
import { RobotMeshes } from "../src/components/viewer/robotMeshes.ts";
import { createRobotRig } from "../src/components/viewer/robotRig.ts";
import { createViewerMotion } from "../src/components/viewer/viewerMotion.ts";

function addPart(robot, name, color, height = 0) {
  const link = new Group();
  link.isURDFLink = true;
  link.name = name;
  robot.add(link);
  const visual = new Group();
  visual.isURDFVisual = true;
  link.add(visual);
  const mesh = new Mesh(new BoxGeometry(0.08, 0.04, 0.02), new MeshBasicMaterial({ color }));
  mesh.position.z = height;
  visual.add(mesh);
  return mesh;
}

test("streamed parts inherit the active style and paint without reprocessing earlier parts", () => {
  const robot = new Group();
  const meshes = new RobotMeshes();
  const names = [];
  const defaults = [];
  const state = {
    viewMode: "xray",
    colorOverrides: { foot_assembly: "#00ffff" },
    onLinkNames: (value) => names.push(value),
    onLinkDefaults: (value) => defaults.push(value),
  };
  const body = addPart(robot, "trunk_assembly", "#abcdef");
  meshes.capture(robot, state);
  const version = body.material.version;
  const foot = addPart(robot, "foot_assembly", "#ffeecc", -0.14);
  meshes.capture(robot, state);
  meshes.capture(robot, state);

  assert.deepEqual(names, []);
  assert.deepEqual(defaults, []);
  meshes.publishPalette(state);
  assert.deepEqual(names, [["foot_assembly", "trunk_assembly"]]);
  assert.deepEqual(defaults, [{ trunk_assembly: "#abcdef", foot_assembly: "#ffeecc" }]);
  assert.equal(body.material.version, version);
  assert.deepEqual(meshes.feet, [foot]);
  assert.equal(foot.material.depthTest, false);
  assert.equal(foot.material.color.getHexString(), "00ffff");
  meshes.setMode("solid");
  assert.equal(foot.material.depthTest, true);
  assert.equal(foot.material.color.getHexString(), "00ffff");
  meshes.setColors({});
  assert.equal(foot.material.color.getHexString(), "ffeecc");

  // Exploding is absolute, even after multiple frames, and reversible.
  const rest = foot.position.clone();
  meshes.explode(1);
  const exploded = foot.position.clone();
  assert.ok(exploded.distanceTo(rest) > 0.1);
  meshes.explode(1);
  assert.deepEqual(foot.position, exploded);
  meshes.explode(0);
  assert.deepEqual(foot.position, rest);
});

test("repeated CAD parts share edge geometry but keep independent paint and highlights", () => {
  const robot = new Group();
  const meshes = new RobotMeshes();
  const left = addPart(robot, "left", "#abcdef");
  const right = addPart(robot, "right", "#ffeecc");
  right.geometry = left.geometry;
  meshes.capture(robot, { viewMode: "solid", colorOverrides: { left: "#00ff00" } });
  meshes.highlight("left", "right");
  const [selected] = left.children;
  const [hovered] = right.children;
  assert.equal(selected.geometry, hovered.geometry);
  assert.notEqual(selected.material, hovered.material);
  assert.equal(selected.material.color.getHexString(), "ffffff");
  assert.equal(hovered.material.color.getHexString(), "67e8f9");
  assert.equal(left.material.color.getHexString(), "00ff00");
  assert.equal(right.material.color.getHexString(), "ffeecc");
  meshes.highlight(null, "right");
  assert.equal(selected.visible, false);
  assert.equal(hovered.visible, true);
});

test("paint outlines are built on first highlight, reused and scoped to the highlighted link", () => {
  const robot = new Group();
  const meshes = new RobotMeshes();
  const state = { viewMode: "solid" };
  const body = addPart(robot, "body", "#abcabc");
  const foot = addPart(robot, "foot", "#abcdef");
  meshes.capture(robot, state);
  meshes.highlight(null, null);
  assert.equal(body.children.length, 0);
  meshes.highlight(null, "body");
  const [outline] = body.children;
  assert.equal(outline.visible, true);
  assert.equal(foot.children.length, 0);

  const extra = addPart(robot, "body", "#abcdef");
  meshes.capture(robot, state);
  meshes.highlight("body", null);
  assert.equal(extra.children[0].visible, true);
  assert.equal(body.children.length, 1);
  assert.equal(body.children[0], outline);
  assert.equal(outline.material.color.getHexString(), "ffffff");
  meshes.highlight(null, null);
  assert.equal(outline.visible, false);
  assert.equal(extra.children[0].visible, false);
});

function makeScene() {
  const scene = new Scene();
  const motion = createViewerMotion(scene, () => false);
  const robot = new Group();
  const neck = new Group();
  robot.add(neck);
  robot.links = { neck_pitch_assembly: neck };
  robot.joints = {};
  addPart(robot, "foot_assembly", "#ffffff", -0.14);
  const rig = createRobotRig(robot);
  const meshes = new RobotMeshes();
  const state = {
    joints: [{ name: "head_yaw", angle_deg: 45 }],
    viewMode: "solid",
    lockPose: true,
    explode: 0,
    animate: false,
    odom: { x_m: 0, y_m: 0, yaw_deg: 0 },
  };
  motion.attach(robot, state);
  motion.prepareFit(robot, state);
  meshes.capture(robot, state);
  function draw(time) {
    motion.observeClock(state);
    return motion.applyFrame(state, rig, meshes, state.explode, time);
  }
  return { motion, state, robot, neck, draw };
}

test("inspection freezes the head but preserves the physical root and releases it on exit", () => {
  const { motion, state, robot, neck, draw } = makeScene();
  const pose = { position: [0.3, 0.2, 0.12], quaternion: [1, 0, 0, 0] };
  state.animationPose = pose;
  draw(1);
  assert.ok(motion.origin.position.y > pose.position[2]); // clear the CAD feet
  assert.ok(Math.abs(neck.rotation.z - Math.PI / 4) < 1e-9);

  state.explode = 0.5;
  draw(2);
  assert.equal(motion.origin.position.y, 0);
  assert.ok(robot.position.z > pose.position[2]);
  assert.equal(Math.abs(neck.rotation.z), 0);

  state.basePose = pose;
  draw(3);
  assert.deepEqual(motion.origin.position, new Vector3(0.3, 0.12, -0.2));
  assert.equal(robot.position.z, 0);
  assert.equal(Math.abs(neck.rotation.z), 0);
  state.explode = 0;
  draw(4);
  assert.ok(Math.abs(neck.rotation.z - Math.PI / 4) < 1e-9);
  assert.equal(motion.origin.position.y, 0.12); // no floor lift in physics

  state.basePose = null;
  state.animationPose = null;
  assert.equal(draw(5), true);
  assert.equal(robot.position.z, 0.12);
  assert.equal(draw(5.2), false);
  assert.ok(Math.abs(robot.position.z - 0.15) < 1e-8);
});

test("foot fades keep rendering active until a stationary simulation resets or the last print fades", () => {
  const { state, draw } = makeScene();
  state.basePose = { position: [0, 0, 0.15], quaternion: [1, 0, 0, 0] };
  state.footPositions = [
    [0, 0.05, 0],
    [0, -0.05, 0],
  ];
  state.simulationTime = 4;
  state.feet = [false, true];
  assert.equal(draw(0), false);
  state.feet = [true, true];
  assert.equal(draw(1), true);
  state.simulationTime = 0;
  assert.equal(draw(2), false);
  state.feet = [true, false];
  assert.equal(draw(3), false);
  state.feet = [true, true];
  assert.equal(draw(4), true);
  assert.equal(draw(10.9), true);
  assert.equal(draw(11), false);
});
