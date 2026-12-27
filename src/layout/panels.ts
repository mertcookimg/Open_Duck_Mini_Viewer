// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

/** Display order, placement and the visibility of newly introduced panels. */
export const PANELS = {
  battery: { label: "Battery", area: "left", visible: false },
  imu: { label: "IMU", area: "left", visible: false },
  jointTrends: { label: "Joint Trends", area: "left", visible: false },
  jointTable: { label: "Joint Table", area: "left", visible: false },
  viewer: { label: "3D Viewer", area: "center", visible: true },
  operator: { label: "Control", area: "right", visible: true },
  poseEditor: { label: "Pose Editor", area: "right", visible: true },
  color: { label: "Color", area: "right", visible: true },
  help: { label: "Help", area: "right", visible: true },
} as const satisfies Record<
  string,
  { label: string; area: "left" | "right" | "center"; visible: boolean }
>;

export type PanelKey = keyof typeof PANELS;
export type PanelVisibility = Record<PanelKey, boolean>;
export const PANEL_KEYS = Object.keys(PANELS) as readonly PanelKey[];

function visibilityFor(isVisible: (key: PanelKey) => boolean): PanelVisibility {
  return Object.fromEntries(PANEL_KEYS.map((key) => [key, isVisible(key)])) as PanelVisibility;
}

export const allPanels = (visible: boolean) => visibilityFor(() => visible);

export const PANEL_PRESETS = {
  Default: visibilityFor((key) => PANELS[key].visible),
  Control: { ...allPanels(false), viewer: true, operator: true },
};

export function parsePanels(raw: unknown): PanelVisibility | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const stored = raw as Record<string, unknown>;
  return visibilityFor((key) => {
    const value = stored[key];
    return typeof value === "boolean" ? value : PANELS[key].visible;
  });
}

// The viewer has a dedicated slot so moving a sidebar cannot remount its canvas.
export type SidePanelKey = Exclude<PanelKey, "viewer">;
const sideKeys = PANEL_KEYS.filter((key) => key !== "viewer");

export function visibleSidePanels(panels: PanelVisibility, area: "left" | "right") {
  return sideKeys.filter((key) => PANELS[key].area === area && panels[key]);
}
