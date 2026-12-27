// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { CAMERA_PRESETS } from "./viewer/cameraPreset";

export function Help() {
  const kbd = "px-1 bg-slate-800 rounded";
  return (
    <div className="bg-slate-900 rounded-lg p-3 text-xs text-slate-400 space-y-1">
      <div className="text-slate-300 uppercase text-[10px]">Robot</div>
      <div>
        <kbd className={kbd}>W A S D</kbd> move · <kbd className={kbd}>Q E</kbd> turn
      </div>
      <div>Both modes support pose editing, motions, Look, painting, and CAD inspection.</div>
      <div>🎯 Center returns to the middle without changing the current pose.</div>
      <div>
        Physics Simulation starts automatically after loading. Release the controls to stop; Pause
        freezes the simulation. Reset simulation restores the starting pose and restarts the walking
        model.
      </div>
      <div>
        Stop walking to play a motion. In Physics Simulation, motions use physics and can make the
        duck fall. Use Reset simulation to stand back up. Movement keys or joysticks return to the
        walking model. Pose sliders also use physics and pause the walking model; movement input or
        clearing the edits returns control to it.
      </div>
      <div>Switching away from the window pauses Physics Simulation. Resume when you return.</div>
      <div className="text-slate-300 uppercase text-[10px] pt-2">3D view</div>
      <div>
        <kbd className={kbd}>← ↑ → ↓</kbd> rotate (Shift = faster)
      </div>
      <div>
        <kbd className={kbd}>+ −</kbd> zoom · <kbd className={kbd}>0</kbd> reset
      </div>
      <div>
        <kbd className={kbd}>{CAMERA_PRESETS.map(({ key }) => key).join(" / ")}</kbd>{" "}
        {CAMERA_PRESETS.map(({ name }) => name).join(" / ")}
      </div>
      <div className="text-slate-300 uppercase text-[10px] pt-2">Paint & look</div>
      <div>
        🎨 Paint → click parts to recolour · <kbd className={kbd}>Esc</kbd> done
      </div>
      <div>
        👀 Look follows the cursor. On touchscreens, tap or drag with one finger to look and use two
        fingers to pan or zoom. Paint pauses Look until you choose Done or press Esc.
      </div>
      <div>
        Axes and Inspect can stay open together when space allows. Explode and Lock pose only change
        the view. Pause freezes the physical robot.
      </div>
      <div className="pt-2 text-slate-500">
        Panels can be shown / hidden from the <span className="text-slate-400">▦ Panels</span> menu
        in the top bar. Drag a divider or focus it with Tab and use the arrow keys. Shift takes
        larger steps. Home and End select the smallest and largest available sizes.
      </div>
    </div>
  );
}
