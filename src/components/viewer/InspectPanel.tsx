// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Dispatch, SetStateAction } from "react";
import type { InspectMode } from "./types";

interface Props {
  viewMode: InspectMode;
  setViewMode: Dispatch<SetStateAction<InspectMode>>;
  explode: number;
  setExplode: Dispatch<SetStateAction<number>>;
  lockPose: boolean;
  setLockPose: Dispatch<SetStateAction<boolean>>;
  animate: boolean;
  setAnimate: Dispatch<SetStateAction<boolean>>;
  /** Physical state continues underneath the presentation-only inspection. */
  physicsMode?: boolean;
}

const MODES: InspectMode[] = ["solid", "transparent", "wireframe", "xray"];

/** Top-right overlay: rendering mode + explode slider + animation/lock toggles. */
export function InspectPanel({
  viewMode,
  setViewMode,
  explode,
  setExplode,
  lockPose,
  setLockPose,
  animate,
  setAnimate,
  physicsMode = false,
}: Props) {
  const row = "flex min-h-7 items-center gap-1.5 cursor-pointer select-none";

  return (
    <div className="flex w-40 flex-col gap-1">
      <select
        aria-label="Rendering style"
        value={viewMode}
        onChange={(e) => setViewMode(e.target.value as InspectMode)}
        className="min-h-8 bg-slate-800 rounded px-1.5 py-1 text-xs"
      >
        {MODES.map((m) => (
          <option key={m} value={m}>
            {m}
          </option>
        ))}
      </select>
      <div>
        <div className="flex justify-between text-[10px] text-slate-400">
          <span>Explode</span>
          <span>{Math.round(explode * 100)}%</span>
        </div>
        <input
          type="range"
          aria-label="Explode"
          min={0}
          max={1}
          step={0.01}
          value={explode}
          disabled={animate}
          onChange={(e) => setExplode(parseFloat(e.target.value))}
          className="w-full"
        />
      </div>
      <label className={row}>
        <input type="checkbox" checked={animate} onChange={(e) => setAnimate(e.target.checked)} />
        Animate (4s loop)
      </label>
      <label className={row}>
        <input type="checkbox" checked={lockPose} onChange={(e) => setLockPose(e.target.checked)} />
        Lock pose while exploded
      </label>
      {physicsMode && (
        <p className="text-[10px] text-slate-400">
          Explode and pose lock change the view only. Simulation keeps running unless paused.
        </p>
      )}
    </div>
  );
}
