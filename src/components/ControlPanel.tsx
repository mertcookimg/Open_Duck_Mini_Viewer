// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { MOTION_NAMES, type MotionName } from "../robot";
import type { Velocity } from "../types";
import { Joystick } from "./Joystick";

export function ControlPanel({
  estopOn,
  activeMotion,
  vel,
  onMove,
  onTurn,
  onEstop,
  onMotion,
  physics = false,
  driveDisabled = false,
  motionsDisabled = false,
  motionPlaying = false,
  inputEpoch = 0,
}: {
  estopOn: boolean;
  activeMotion?: MotionName | null;
  /** Current commanded velocity (keyboard or joystick) — owned by useVelocityControl. */
  vel: Velocity;
  onMove: (x: number, y: number) => void;
  onTurn: (x: number, y: number) => void;
  onEstop: () => void;
  onMotion: (name: MotionName) => void;
  physics?: boolean;
  driveDisabled?: boolean;
  motionsDisabled?: boolean;
  motionPlaying?: boolean;
  inputEpoch?: number;
}) {
  const motionBtn = "py-2 rounded text-sm capitalize disabled:opacity-40 ";
  return (
    <div className="bg-slate-900 rounded-lg p-2 space-y-2 sm:p-3 sm:space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-xs uppercase text-slate-400">Control</span>
        <button
          type="button"
          onClick={onEstop}
          className={`min-h-11 flex-1 rounded px-2 py-2 text-xs font-bold tracking-wide ${
            estopOn
              ? "bg-amber-500 hover:bg-amber-400 text-slate-900"
              : "bg-rose-700 hover:bg-rose-600 text-white"
          }`}
        >
          {estopOn ? "RELEASE E-STOP" : "EMERGENCY STOP"}
        </button>
      </div>

      <div className="grid grid-cols-2 justify-items-center gap-2">
        <Joystick
          key={`move-${inputEpoch}`}
          label="MOVE (W/A/S/D)"
          onChange={onMove}
          value={{ x: vel.vy, y: vel.vx }}
          disabled={estopOn || driveDisabled}
        />
        <Joystick
          key={`turn-${inputEpoch}`}
          label="TURN (Q/E)"
          onChange={onTurn}
          value={{ x: vel.wz, y: 0 }}
          disabled={estopOn || driveDisabled}
        />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {MOTION_NAMES.map((name) => (
          <button
            key={name}
            disabled={estopOn || motionsDisabled}
            title={physics ? "Stop walking to play a motion" : undefined}
            onClick={() => onMotion(name)}
            className={
              motionBtn +
              (activeMotion === name && !estopOn
                ? "bg-duck-600 hover:bg-duck-500 text-white"
                : "bg-slate-800 hover:bg-slate-700")
            }
          >
            {name}
          </button>
        ))}
      </div>

      {physics && (
        <div className="text-[11px] text-slate-400 text-center">
          {driveDisabled
            ? "Resume the simulation to drive. Stop walking to play a motion."
            : motionPlaying
              ? "Use the movement controls to return to walking. Motions can make the duck fall."
              : "Release the movement controls to stop walking and play a motion."}
        </div>
      )}

      {estopOn && (
        <div className="text-[11px] text-amber-400/90 text-center">
          E-stop engaged — movement and motions are ignored until released.
        </div>
      )}
    </div>
  );
}
