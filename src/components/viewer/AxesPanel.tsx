// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { ChangeEvent, Dispatch, SetStateAction } from "react";
import type { AxesState } from "./types";

interface Props {
  axes: AxesState;
  setAxes: Dispatch<SetStateAction<AxesState>>;
}

/** Top-left overlay: world / body / joint axis-helper toggles. */
export function AxesPanel({ axes, setAxes }: Props) {
  const toggle = (key: keyof AxesState) => (e: ChangeEvent<HTMLInputElement>) =>
    setAxes((s) => ({ ...s, [key]: e.target.checked }));
  const row = "flex min-h-7 items-center gap-1.5 cursor-pointer select-none";

  return (
    <>
      <label className={row}>
        <input type="checkbox" checked={axes.world} onChange={toggle("world")} />
        World
      </label>
      <label className={row}>
        <input type="checkbox" checked={axes.body} onChange={toggle("body")} />
        Body
      </label>
      <label className={row}>
        <input type="checkbox" checked={axes.joint} onChange={toggle("joint")} />
        Joints
      </label>
      <div className="flex gap-2 pt-1 mt-1 border-t border-slate-700 text-[10px]">
        <span className="text-red-400">X</span>
        <span className="text-green-400">Y</span>
        <span className="text-blue-400">Z</span>
      </div>
    </>
  );
}
