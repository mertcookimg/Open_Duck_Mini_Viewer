// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { RobotMeshes } from "../src/components/viewer/robotMeshes.ts";
import { captureNewMeshes } from "../src/components/viewer/meshCapture.ts";

function robotWithHelpers() {
  const robot = new THREE.Group();
  robot.name = "robot";
  const link = new THREE.Group();
  link.name = "trunk_assembly";
  link.isURDFLink = true;
  robot.links = { [link.name]: link };
  robot.add(link);

  const cad = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.1, 0.1),
    new THREE.MeshStandardMaterial({ color: "#abcdef" }),
  );
  link.add(cad);

  const bodyAxes = new THREE.AxesHelper(0.12);
  bodyAxes.visible = false;
  robot.add(bodyAxes);
  const joint = new THREE.Group();
  link.add(joint);
  const jointAxes = new THREE.AxesHelper(0.05);
  const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), undefined, 0.05);
  joint.add(jointAxes, arrow);

  return { robot, cad, bodyAxes, helperParts: [bodyAxes, jointAxes, arrow.line, arrow.cone] };
}

test("mesh capture excludes body and joint helpers without changing their materials", () => {
  const { robot, cad, helperParts } = robotWithHelpers();
  const originalMaterial = cad.material;
  const helperMaterials = helperParts.map((helper) => helper.material);

  const captured = captureNewMeshes(robot, []);

  assert.equal(captured.length, 1);
  assert.equal(captured[0].mesh, cad);
  assert.equal(captured[0].linkName, "trunk_assembly");
  assert.notEqual(cad.material, originalMaterial);
  assert.equal(cad.material.color.getHex(), originalMaterial.color.getHex());
  for (const [index, helper] of helperParts.entries()) {
    assert.equal(helper.material, helperMaterials[index]);
  }

  // Streaming another capture must not clone an already registered material.
  const capturedMaterial = cad.material;
  assert.deepEqual(captureNewMeshes(robot, captured), []);
  assert.equal(cad.material, capturedMaterial);
});

test("captured paint targets do not include a hidden axis with a wide line hit area", () => {
  const { robot, bodyAxes } = robotWithHelpers();
  const captured = captureNewMeshes(robot, []);
  robot.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(0, 0, 2);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(-0.93, 0), camera);

  // Three raycasts hidden lines, using a default threshold of one world unit.
  // The helper therefore reports a hit far away from this 10 cm CAD box.
  assert.equal(bodyAxes.visible, false);
  assert.ok(raycaster.intersectObject(bodyAxes, false).length > 0);
  assert.deepEqual(
    raycaster.intersectObjects(
      captured.map((info) => info.mesh),
      false,
    ),
    [],
  );
});

test("each material slot retains its own tint and inspection defaults", () => {
  const { robot, cad } = robotWithHelpers();
  const first = new THREE.MeshBasicMaterial({ color: "#aa2244", vertexColors: true });
  const second = new THREE.MeshBasicMaterial({
    color: "#2244aa",
    opacity: 0.55,
    transparent: true,
    depthWrite: false,
  });
  cad.material = [new THREE.MeshDepthMaterial(), first, second];
  cad.renderOrder = 7;
  const meshes = new RobotMeshes();
  const state = {
    viewMode: "xray",
    colorOverrides: { trunk_assembly: "#00ff00" },
    onLinkDefaults: (defaults) => assert.deepEqual(defaults, { trunk_assembly: "#aa2244" }),
  };
  meshes.capture(robot, state);
  meshes.publishPalette(state);
  const [, a, b] = cad.material;
  assert.equal(a.color.getHexString(), "00ff00");
  assert.equal(b.depthTest, false);
  assert.equal(a.vertexColors, false);
  assert.equal(first.vertexColors, true);
  assert.equal(second.color.getHexString(), "2244aa");
  meshes.setMode("wireframe");
  meshes.setColors({});
  meshes.setMode("solid");
  assert.equal(cad.renderOrder, 7);
  for (const [mat, original] of [
    [a, first],
    [b, second],
  ]) {
    assert.notEqual(mat, original);
    for (const key of [
      "vertexColors",
      "depthTest",
      "depthWrite",
      "wireframe",
      "transparent",
      "opacity",
      "color",
    ]) {
      assert.deepEqual(mat[key], original[key]);
    }
  }
});
