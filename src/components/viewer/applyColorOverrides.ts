// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { ColorOverrides } from "../../paint";
import type { MeshInfo } from "./types";

/** Paint owns tint and vertex colors. Inspection and selection are independent. */
export function applyColorOverrides(infos: MeshInfo[], overrides: ColorOverrides): void {
  for (const { linkName, materials } of infos) {
    const override = linkName ? overrides[linkName] : undefined;
    for (const { material, original } of materials) {
      if (!material.color || !original.color) continue;
      if (override) material.color.set(override);
      else material.color.copy(original.color);
      // Changing a uniform tint is cheap. Only a shader feature change needs recompilation.
      const vertexColors = override ? false : original.vertexColors;
      if (material.vertexColors !== vertexColors) {
        material.vertexColors = vertexColors;
        material.needsUpdate = true;
      }
    }
  }
}
