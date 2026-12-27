// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useState } from "react";
import { parsePaintDraft } from "../paint";

interface Props {
  canPaintAll: boolean;
  paintColor: string;
  selectedLink: string | null;
  hoveredLink: string | null;
  overrides: Record<string, string>;
  onPaintColorChange: (hex: string) => void;
  onRandomizeAll: () => void;
  onResetSelected: () => void;
  onResetAll: () => void;
  onClose: () => void;
}

const PRESETS = [
  "#ffffff",
  "#1f2937",
  "#ef4444",
  "#f59e0b",
  "#facc15",
  "#10b981",
  "#3b82f6",
  "#a855f7",
];

/**
 * Bottom-of-viewer paint controls. Bucket-tool model: clicking a part on
 * the 3D model paints it with `paintColor`; the picker / presets / hex
 * input edit `paintColor` and live-update whatever part was last clicked.
 */
export function PaintToolbar({
  canPaintAll,
  paintColor,
  selectedLink,
  hoveredLink,
  overrides,
  onPaintColorChange,
  onRandomizeAll,
  onResetSelected,
  onResetAll,
  onClose,
}: Props) {
  const overrideCount = Object.keys(overrides).length;
  const overrideForSelected = selectedLink ? overrides[selectedLink] : undefined;
  const previewLink = hoveredLink ?? selectedLink;

  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const commitHex = (draft: string | null) => {
    const hex = parsePaintDraft(draft);
    setHexDraft(null);
    if (hex) onPaintColorChange(hex);
  };

  const toolBtn =
    "px-2 py-1 rounded text-[11px] bg-slate-800 hover:bg-slate-700 " +
    "disabled:opacity-40 disabled:hover:bg-slate-800 text-slate-200";

  return (
    <div
      role="toolbar"
      aria-label="Paint tools"
      className={
        "shrink-0 max-h-[40%] overflow-y-auto " +
        "bg-slate-900/90 backdrop-blur rounded-lg " +
        "border border-slate-700 shadow-lg p-2 flex flex-wrap " +
        "items-center justify-center gap-2 text-xs text-slate-200"
      }
    >
      <input
        type="color"
        value={paintColor}
        onInput={(e) => onPaintColorChange(e.currentTarget.value)}
        className="w-8 h-7 shrink-0 bg-transparent border border-slate-700 rounded cursor-pointer"
        title="Pick a colour"
      />
      <input
        type="text"
        value={hexDraft ?? paintColor}
        onChange={(e) => setHexDraft(e.target.value)}
        onBlur={() => commitHex(hexDraft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") commitHex(e.currentTarget.value);
        }}
        aria-label="Paint color hex code"
        placeholder="#rrggbb"
        className="w-20 shrink-0 px-1.5 py-1 rounded text-[11px] bg-slate-800 border border-slate-700 font-mono text-slate-200 placeholder:text-slate-500"
      />
      {PRESETS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onPaintColorChange(c)}
          title={c}
          className="w-6 h-6 pointer-coarse:size-8 shrink-0 rounded border border-slate-700 hover:scale-110 transition-transform"
          style={{ background: c }}
        />
      ))}
      <span
        aria-label="Paint target"
        title={previewLink ?? undefined}
        className="text-[10px] text-slate-400 truncate max-w-[10rem]"
      >
        {previewLink ? (
          <>
            <span className="uppercase mr-1">{hoveredLink ? "Target" : "Selected"}</span>
            <span className={hoveredLink ? "text-cyan-300" : "text-slate-200"}>
              {previewLink.replaceAll("_", " ")}
            </span>
          </>
        ) : (
          <span className="italic">Click a part to paint it</span>
        )}
      </span>
      <button
        type="button"
        onClick={onRandomizeAll}
        disabled={!canPaintAll}
        className={toolBtn + " shrink-0"}
        title="Give every part a random colour"
      >
        🎲 Random
      </button>
      <button
        type="button"
        onClick={onResetSelected}
        disabled={!selectedLink || !overrideForSelected}
        className={toolBtn + " shrink-0"}
        title="Restore the last-clicked part to its original colour"
      >
        Reset
      </button>
      <button
        type="button"
        onClick={onResetAll}
        disabled={overrideCount === 0}
        className={toolBtn + " shrink-0"}
        title="Restore every part"
      >
        Reset all
      </button>
      <button
        type="button"
        onClick={onClose}
        className="px-3 py-1 shrink-0 rounded text-[11px] bg-duck-600 hover:bg-duck-500 text-white"
      >
        Done
      </button>
    </div>
  );
}
