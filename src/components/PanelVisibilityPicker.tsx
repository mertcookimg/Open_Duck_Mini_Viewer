// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { memo } from "react";
import { useDropdown } from "../hooks/useDropdown";
import {
  PANEL_KEYS,
  PANEL_PRESETS,
  PANELS,
  type PanelKey,
  type PanelVisibility,
} from "../layout/panels";

interface Props {
  panels: PanelVisibility;
  onToggle: (key: PanelKey) => void;
  onSetAll: (value: boolean) => void;
  onApplyPreset: (preset: PanelVisibility) => void;
}

/**
 * "Panels" button + dropdown. Lives in the status bar so panel management
 * costs zero vertical space when closed. Closes on outside-click or Esc.
 */
export const PanelVisibilityPicker = memo(function PanelVisibilityPicker({
  panels,
  onToggle,
  onSetAll,
  onApplyPreset,
}: Props) {
  const { open, setOpen, rootRef, triggerRef } = useDropdown();
  const activePresetName = Object.entries(PANEL_PRESETS).find(([, preset]) =>
    PANEL_KEYS.every((key) => panels[key] === preset[key]),
  )?.[0];
  const visibleCount = PANEL_KEYS.filter((key) => panels[key]).length;
  const total = PANEL_KEYS.length;

  const btn =
    "pointer-coarse:min-h-9 px-2 py-1 rounded text-[11px] border bg-slate-800 border-slate-700 " +
    "text-slate-300 hover:bg-slate-700";
  const active =
    "pointer-coarse:min-h-9 px-2 py-1 rounded text-[11px] border bg-duck-600 border-duck-500 text-white";

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        ref={triggerRef}
        title="Show / hide panels"
        className={`inline-flex items-center gap-1.5 px-2 py-1 rounded text-xs border transition-colors ${
          open
            ? "bg-slate-700 border-slate-600 text-slate-100"
            : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
        }`}
      >
        <span aria-hidden="true">▦</span>
        <span>Panels</span>
        <span className="text-slate-500 tabular-nums">
          {visibleCount}/{total}
        </span>
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 max-h-[calc(100dvh-6rem)] overflow-y-auto z-50 w-72 max-w-[calc(100vw-3rem)] bg-slate-900/95 backdrop-blur border border-slate-700 rounded-lg shadow-xl p-3 space-y-2">
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Panel presets"
          >
            <span className="text-[10px] text-slate-500 mr-1 w-full">Presets</span>
            {Object.entries(PANEL_PRESETS).map(([name, preset]) => (
              <button
                key={name}
                type="button"
                onClick={() => onApplyPreset(preset)}
                aria-pressed={activePresetName === name}
                className={activePresetName === name ? active : btn}
              >
                {name}
              </button>
            ))}
          </div>
          <div
            className="flex flex-wrap items-center gap-1"
            role="group"
            aria-label="Visible panels"
          >
            <span className="text-[10px] text-slate-500 mr-1 w-full">Panels</span>
            {PANEL_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => onToggle(key)}
                aria-pressed={panels[key]}
                className={panels[key] ? active : btn}
              >
                {PANELS[key].label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 pt-1 border-t border-slate-800">
            <button type="button" onClick={() => onSetAll(true)} className={btn}>
              All on
            </button>
            <button type="button" onClick={() => onSetAll(false)} className={btn}>
              All off
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
