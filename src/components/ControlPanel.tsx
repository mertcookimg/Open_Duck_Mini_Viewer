// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command } from "../types";
import type { Velocity } from "../hooks/useVelocityControl";
import { Joystick } from "./Joystick";

const MOTIONS = ["stand", "home", "bow", "wave", "headbang", "dance"] as const;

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
  activeMotion?: string | null;
  /** Current commanded velocity (keyboard or joystick) — owned by useVelocityControl. */
  vel: Velocity;
  onMove: (x: number, y: number) => void;
  onTurn: (x: number, y: number) => void;
  onEstop: () => void;
  onMotion: (name: Extract<Command, { kind: "motion" }>["name"]) => void;
  physics?: boolean;
  driveDisabled?: boolean;
  motionsDisabled?: boolean;
  motionPlaying?: boolean;
  inputEpoch?: number;
}) {
  const motionBtn = "py-2 rounded text-sm capitalize disabled:opacity-40 ";
  return (
    <div className="bg-slate-900 rounded-lg p-3 space-y-3">
      <div className="text-xs uppercase text-slate-400">Control</div>

      <div className="flex flex-wrap gap-4 justify-around">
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
        {MOTIONS.map((name) => (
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

      <button
        onClick={onEstop}
        className={`w-full py-3 rounded font-bold tracking-wide ${
          estopOn
            ? "bg-amber-500 hover:bg-amber-400 text-slate-900"
            : "bg-rose-600 hover:bg-rose-500"
        }`}
      >
        {estopOn ? "RELEASE E-STOP" : "EMERGENCY STOP"}
      </button>
    </div>
  );
}
