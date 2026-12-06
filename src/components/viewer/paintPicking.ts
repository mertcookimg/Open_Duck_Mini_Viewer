// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

export interface PaintHit {
  link: string;
  distance: number;
}

const DIAGONAL = Math.SQRT1_2;
const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-DIAGONAL, -DIAGONAL],
  [DIAGONAL, -DIAGONAL],
  [-DIAGONAL, DIAGONAL],
  [DIAGONAL, DIAGONAL],
];
// Construct offsets once, in CSS pixels. Diagonals belong to the same radius
// as their cardinal neighbors rather than reaching farther across the screen.
const RINGS = [4, 8, 12, 16, 20].map((radius) =>
  DIRECTIONS.map(([x, y]) => [x * radius, y * radius] as const),
);

/** Prefer the point under the pointer, then the closest sampled screen radius. */
export function pickPaintHit(
  sample: (dx: number, dy: number) => PaintHit | null,
  pointerType = "mouse",
): PaintHit | null {
  const center = sample(0, 0);
  if (center) return center;

  const ringCount = pointerType === "touch" ? RINGS.length : 3;
  for (let index = 0; index < ringCount; index++) {
    let nearest: PaintHit | null = null;
    for (const offset of RINGS[index]) {
      const hit = sample(offset[0], offset[1]);
      // Depth resolves competing hits only at this screen radius. A closer
      // camera-space surface on a farther ring must not steal the selection.
      if (hit && (!nearest || hit.distance < nearest.distance)) nearest = hit;
    }
    if (nearest) return nearest;
  }
  return null;
}
