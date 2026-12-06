// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Material, Mesh, Object3D, Texture } from "three";

/**
 * One disposer per scene. Revisit it after outstanding mesh downloads finish:
 * newly attached resources are released, while shared resources are freed once.
 */
export function createSceneDisposer(): (root: Object3D) => void {
  const released = new WeakSet<object>();
  const release = (resource: { dispose(): void }) => {
    if (released.has(resource)) return;
    released.add(resource);
    resource.dispose();
  };
  const releaseMaterial = (material: Material) => {
    for (const value of Object.values(material)) {
      if (value && typeof value === "object" && (value as Texture).isTexture) release(value);
    }
    release(material);
  };
  return (root) => {
    root.traverse((object) => {
      const { geometry, material } = object as Partial<Mesh>;
      if (geometry) release(geometry);
      if (Array.isArray(material)) material.forEach(releaseMaterial);
      else if (material) releaseMaterial(material);
    });
  };
}
