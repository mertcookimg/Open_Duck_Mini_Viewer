// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

export const DEFAULT_COLUMNS = { left: 280, right: 280 };
export const DEFAULT_ROWS = { top: 220, bottom: 220 };
export const MIN_ROW_HEIGHT = 100;
export const MIN_COLUMN_WIDTH = 240;
const MAX_PANEL_SIZE = 800;
const MIN_VIEWER_WIDTH = 240;
const NARROW_BREAKPOINT = 640;

const columnWidth = (value: number) => Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_PANEL_SIZE, value));
const rowHeight = (value: number) => Math.max(MIN_ROW_HEIGHT, Math.min(MAX_PANEL_SIZE, value));

const validSize = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

// Preserve the existing localStorage format and clamp restored and dragged sizes identically.
export function parseColumns(raw: unknown) {
  if (!raw || typeof raw !== "object" || !("left" in raw) || !("right" in raw)) return null;
  if (!validSize(raw.left) || !validSize(raw.right)) return null;
  return { left: columnWidth(raw.left), right: columnWidth(raw.right) };
}

export function parseRows(raw: unknown) {
  if (!raw || typeof raw !== "object" || !("top" in raw) || !("bottom" in raw)) return null;
  if (!validSize(raw.top) || !validSize(raw.bottom)) return null;
  return { top: rowHeight(raw.top), bottom: rowHeight(raw.bottom) };
}

interface LayoutOptions {
  width: number;
  height: number;
  columns: typeof DEFAULT_COLUMNS;
  rows: typeof DEFAULT_ROWS;
  left: boolean;
  right: boolean;
  viewer: boolean;
  painting: boolean;
  operator: boolean;
}

/** Keep the opposite divider stationary during edits in the current layout.
 * Only the edited side's preference belongs in localStorage. */
export interface PanelAnchor {
  stacked: boolean;
  available: number;
  before?: number;
  after?: number;
}

/** Reserve the viewer and the visible panels' minima, then scale only the
 * extra space. A temporary constraint must never change the saved sizes. */
export function panelLayout(
  { width, height, columns, rows, left, right, viewer, painting, operator }: LayoutOptions,
  anchor?: PanelAnchor,
) {
  const count = Number(left) + Number(right);
  // 12px padding on both ends, a 4px separator and two 8px gaps per side.
  const overhead = 24 + count * 20;
  const stacked =
    // A short landscape phone can fit a viewer and a single side panel.
    // Stacking here would put the lower controls below the screen.
    (width < NARROW_BREAKPOINT && !(height < 340 && width >= 540)) ||
    (viewer && width < overhead + count * MIN_COLUMN_WIDTH + MIN_VIEWER_WIDTH);
  // Leave room for the camera controls above the wrapping paint toolbar.
  const viewerMinHeight = stacked ? (painting ? 320 : 250) : painting ? 242 : 196;
  const minimum = stacked ? MIN_ROW_HEIGHT : MIN_COLUMN_WIDTH;
  const available = (stacked ? height - viewerMinHeight : width - MIN_VIEWER_WIDTH) - overhead;
  const fixed =
    left && right && anchor?.stacked === stacked && anchor.available === available ? anchor : null;
  // Reserve room for both sticks before dividing the spare space. Applying
  // this floor afterwards would grow the stack even when both panels fit.
  const controlsMin = stacked && operator ? Math.min(rows.bottom, DEFAULT_ROWS.bottom) : minimum;
  const reserved = (left ? minimum : 0) + (right ? controlsMin : 0);
  const spare = Math.max(0, available - reserved);
  const desiredBefore = fixed?.before ?? (stacked ? rows.top : columns.left);
  const desiredAfter = fixed?.after ?? (stacked ? rows.bottom : columns.right);
  const before = left ? desiredBefore - minimum : 0;
  const after = right ? Math.max(0, desiredAfter - controlsMin) : 0;
  const scale = before + after > 0 ? Math.min(1, spare / (before + after)) : 0;
  const shownBefore = left ? minimum + Math.floor(before * scale) : 0;
  const shownAfter = right ? controlsMin + Math.floor(after * scale) : 0;
  const limit = stacked ? rowHeight : columnWidth;
  return {
    stacked,
    available,
    viewerMinHeight,
    before: shownBefore,
    after: shownAfter,
    maxBefore: limit(Math.floor(available - shownAfter)),
    maxAfter: limit(
      Math.max(stacked && operator ? DEFAULT_ROWS.bottom : 0, Math.floor(available - shownBefore)),
    ),
  };
}
