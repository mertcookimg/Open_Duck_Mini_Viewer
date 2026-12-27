// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import * as THREE from "three";
import type { URDFRobot } from "urdf-loader";
import type { MaterialSlot, MeshInfo } from "./types";

function isCadMesh(obj: THREE.Object3D): obj is THREE.Mesh {
  // Helpers also expose geometry/material. AxesHelper even has its own type
  // string, and its wide line raycast can hit far outside the visible robot.
  if (!(obj as THREE.Mesh).isMesh) return false;
  const parentType = (obj.parent as { type?: string } | null)?.type;
  if (parentType === "ArrowHelper" || parentType === "AxesHelper") return false;
  return true;
}

function findLinkName(mesh: THREE.Object3D, robot: URDFRobot): string | null {
  let cur: THREE.Object3D | null = mesh.parent;
  while (cur) {
    const name = cur.name;
    if ((cur as { isURDFLink?: boolean }).isURDFLink && name) return name;
    if (name && robot.links?.[name] === cur) return name;
    if (cur === robot) {
      return robot.name || null;
    }
    cur = cur.parent;
  }
  return null;
}

// A URDF may share a material across meshes or assign several to one mesh.
// Isolate the editable copies here and snapshot each slot before styling it.
function captureMaterials(mesh: THREE.Mesh): MaterialSlot[] {
  const slots: MaterialSlot[] = [];
  const capture = (source: MaterialSlot["material"]) => {
    const material = source.clone();
    const { color, vertexColors, opacity, transparent, wireframe, depthTest, depthWrite } = source;
    slots.push({
      material,
      original: {
        color: color?.clone(),
        vertexColors,
        opacity,
        transparent,
        wireframe,
        depthTest,
        depthWrite,
      },
    });
    return material;
  };
  mesh.material = Array.isArray(mesh.material)
    ? mesh.material.map(capture)
    : capture(mesh.material);
  return slots;
}

export function captureNewMeshes(robot: URDFRobot, existing: MeshInfo[]): MeshInfo[] {
  const seen = new Set<THREE.Object3D>(existing.map((i) => i.mesh));
  const robotCenter = new THREE.Vector3();
  new THREE.Box3().setFromObject(robot).getCenter(robotCenter);
  const meshBox = new THREE.Box3();
  const meshCenter = new THREE.Vector3();
  const out: MeshInfo[] = [];

  robot.traverse((obj) => {
    if (!isCadMesh(obj)) return;
    if (seen.has(obj)) return;
    const mesh = obj;

    meshBox.setFromObject(mesh);
    if (meshBox.isEmpty()) mesh.getWorldPosition(meshCenter);
    else meshBox.getCenter(meshCenter);

    const outward = meshCenter.clone().sub(robotCenter);
    if (outward.lengthSq() < 1e-10) outward.set(0, 1, 0);
    else outward.normalize();

    out.push({
      mesh,
      linkName: findLinkName(mesh, robot),
      restPos: mesh.position.clone(),
      outwardWorld: outward,
      originalRenderOrder: mesh.renderOrder,
      materials: captureMaterials(mesh),
    });
  });
  return out;
}
