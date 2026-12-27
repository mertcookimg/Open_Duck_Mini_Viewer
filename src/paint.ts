// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** null is an untouched field. A blur without edits must not repaint a reset link. */
export function parsePaintDraft(draft: string | null): string | null {
  if (draft === null) return null;
  const value = draft.trim();
  const hex = value.startsWith("#") ? value : "#" + value;
  return HEX_COLOR.test(hex) ? hex.toLowerCase() : null;
}

export type ColorOverrides = Record<string, string>;

export function parseOverrides(raw: unknown): ColorOverrides | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const next: ColorOverrides = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string" && HEX_COLOR.test(value)) next[key] = value;
  }
  return next;
}

// Hue across the full circle, kept in a saturation/lightness band that
// reads as "colourful but not muddy or washed out" — used by the
// randomise-all-parts action.
export function randomVibrantHex(): string {
  const h = Math.floor(Math.random() * 360);
  const s = 65 + Math.random() * 20; // 65–85 %
  const l = 50 + Math.random() * 15; // 50–65 %
  const sN = s / 100;
  const lN = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sN * Math.min(lN, 1 - lN);
  const f = (n: number) => {
    const c = lN - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
