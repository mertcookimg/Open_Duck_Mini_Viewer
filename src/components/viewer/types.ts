// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type * as THREE from "three";
import type { Imu, LookTarget, Telemetry } from "../../types";

export type InspectMode = "solid" | "transparent" | "wireframe" | "xray";

export interface AxesState {
  world: boolean;
  body: boolean;
  joint: boolean;
}

/** Subset of telemetry consumed by the scene, shared with the idle-frame check. */
export interface VisualState extends Pick<
  Telemetry,
  "joints" | "odom" | "feet" | "basePose" | "animationPose" | "footPositions"
> {
  imu: Imu | undefined;
  /** A backwards jump identifies a simulation reset and clears the foot trail. */
  simulationTime?: number;
}

export interface ViewerProps extends VisualState {
  colorOverrides?: Record<string, string>;
  onLinkNames?: (names: string[]) => void;
  onLinkDefaults?: (defaults: Record<string, string>) => void;
  paintMode?: boolean;
  selectedLink?: string | null;
  onSelectLink?: (name: string | null) => void;
  onHoverLink?: (name: string | null) => void;
  lookMode?: boolean;
  onLook?: (target: LookTarget) => void;
}

export interface ViewerState extends ViewerProps {
  axes: AxesState;
  viewMode: InspectMode;
  explode: number;
  lockPose: boolean;
  animate: boolean;
}

export type ViewerStatus = "loading" | "ready" | "missing" | "unavailable";

type CadMaterial = THREE.Material & { color?: THREE.Color; wireframe?: boolean };

export interface MaterialSlot {
  material: CadMaterial;
  original: Readonly<
    Pick<
      CadMaterial,
      | "color"
      | "vertexColors"
      | "opacity"
      | "transparent"
      | "wireframe"
      | "depthTest"
      | "depthWrite"
    >
  >;
}

export interface MeshInfo {
  mesh: THREE.Mesh;
  linkName: string | null;
  restPos: THREE.Vector3;
  outwardWorld: THREE.Vector3;
  originalRenderOrder: number;
  materials: MaterialSlot[];
}
