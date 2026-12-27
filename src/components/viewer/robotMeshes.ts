// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import * as THREE from "three";
import type { URDFRobot } from "urdf-loader";
import { applyMaterialMode } from "./applyMaterialMode.ts";
import { applyColorOverrides } from "./applyColorOverrides.ts";
import { captureNewMeshes } from "./meshCapture.ts";
import { isFootVisualMesh } from "./floorAlignment.ts";
import { EXPLODE_SCALE, RENDER_ORDER_HELPER } from "./config.ts";
import type { InspectMode, MeshInfo, ViewerState } from "./types";

interface Part {
  mesh: THREE.Mesh;
  outline?: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
}

/** Shared index of the CAD meshes that have streamed into one scene. */
export class RobotMeshes {
  readonly feet: THREE.Mesh[] = [];
  private readonly infos: MeshInfo[] = [];
  private readonly parts = new Map<string, Part[]>();
  private readonly edges = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>();
  private readonly defaults: Record<string, string> = {};
  private readonly meshes: THREE.Mesh[] = [];
  private readonly links = new Map<THREE.Object3D, string>();
  private readonly intersections: THREE.Intersection[] = [];
  private readonly rotation = new THREE.Quaternion();
  private readonly direction = new THREE.Vector3();

  capture(robot: URDFRobot, state: ViewerState) {
    const fresh = captureNewMeshes(robot, this.infos);
    if (!fresh.length) return;
    this.infos.push(...fresh);
    for (const { mesh, linkName, materials } of fresh) {
      this.meshes.push(mesh);
      if (!linkName) continue;
      if (isFootVisualMesh(mesh, linkName)) this.feet.push(mesh);
      this.links.set(mesh, linkName);
      const parts = this.parts.get(linkName) ?? [];
      parts.push({ mesh });
      this.parts.set(linkName, parts);
      const color = materials.find(({ original }) => original.color)?.original.color;
      if (color) this.defaults[linkName] ??= "#" + color.getHexString();
    }
    applyMaterialMode(fresh, state.viewMode);
    applyColorOverrides(fresh, state.colorOverrides ?? {});
  }

  // A bulk paint action replaces the saved palette. Only expose a complete model.
  publishPalette(state: ViewerState) {
    state.onLinkNames?.([...this.parts.keys()].sort());
    state.onLinkDefaults?.({ ...this.defaults });
  }

  setMode(mode: InspectMode) {
    applyMaterialMode(this.infos, mode);
  }

  setColors(colors: ViewerState["colorOverrides"]) {
    applyColorOverrides(this.infos, colors ?? {});
  }

  pick(raycaster: THREE.Raycaster) {
    this.intersections.length = 0;
    raycaster.intersectObjects(this.meshes, false, this.intersections);
    const hit = this.intersections[0];
    const link = hit && this.links.get(hit.object);
    return link ? { link, distance: hit.distance } : null;
  }

  private addOutline(mesh: THREE.Mesh) {
    let geometry = this.edges.get(mesh.geometry);
    if (!geometry) {
      geometry = new THREE.EdgesGeometry(mesh.geometry, 30);
      this.edges.set(mesh.geometry, geometry);
    }
    const line = new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ depthTest: false, transparent: true }),
    );
    line.renderOrder = RENDER_ORDER_HELPER + 1;
    mesh.add(line);
    return line;
  }

  highlight(selected: string | null, hover: string | null) {
    for (const [link, parts] of this.parts) {
      const preview = link === hover;
      for (const part of parts) {
        if (!preview && link !== selected) {
          if (part.outline) part.outline.visible = false;
          continue;
        }
        // Computing edges traverses every triangle. Defer it until a part is painted.
        const line = (part.outline ??= this.addOutline(part.mesh));
        line.visible = true;
        line.material.color.setHex(preview ? 0x67e8f9 : 0xffffff);
        line.material.opacity = preview ? 0.85 : 0.5;
      }
    }
  }

  explode(factor: number) {
    // Recompute local directions to stay radial as the joints rotate.
    const distance = factor * EXPLODE_SCALE;
    for (const { mesh, restPos, outwardWorld } of this.infos) {
      mesh.position.copy(restPos);
      if (distance === 0 || !mesh.parent) continue;
      mesh.parent.getWorldQuaternion(this.rotation).invert();
      this.direction.copy(outwardWorld).applyQuaternion(this.rotation);
      mesh.position.addScaledVector(this.direction, distance);
    }
  }
}
