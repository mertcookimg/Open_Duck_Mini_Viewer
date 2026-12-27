// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { BackendKind, MotionName } from "../robot";
import type { ControlAvailability } from "../robot/controlAvailability";
import type { SimulationStatus } from "../types";
import { Loading } from "./Loading";

interface Props {
  availability: ControlAvailability;
  motion?: MotionName | null;
  onBackendChange: (backend: BackendKind) => void;
  onPause: (paused: boolean) => void;
  onReset: () => void;
}

function statusLabel(
  state: SimulationStatus["state"] | undefined,
  controller: SimulationStatus["controller"],
  motion?: MotionName | null,
) {
  if (state === "error") return "Unavailable";
  const running = state === "running";
  if (controller === "pose")
    return running ? "Pose editing · walking model paused" : "Paused · pose editing";
  if (controller === "motion") {
    const name = motion ?? "playing";
    return running ? `Motion: ${name} · walking model paused` : `Paused · motion: ${name}`;
  }
  return running ? "Running" : "Paused";
}

/** Kept outside the optional panels so Pause/Reset always remain accessible. */
export function SimulationPanel({
  availability,
  motion,
  onBackendChange,
  onPause,
  onReset,
}: Props) {
  const { physics, state, simulationReady: ready, controller, simulation, estopOn } = availability;
  const running = state === "running";
  const button =
    "min-h-8 whitespace-nowrap px-3 py-1.5 rounded text-xs border transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="simulation-panel shrink-0 px-3 py-2 border-b border-slate-800 bg-slate-950 space-y-2">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:gap-4">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 xl:flex-1">
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Robot mode">
            <button
              type="button"
              aria-pressed={!physics}
              onClick={() => onBackendChange("animation")}
              className={`${button} ${!physics ? "bg-slate-700 border-slate-500 text-white" : "border-slate-700 text-slate-400 hover:bg-slate-800"}`}
            >
              Animation
            </button>
            <button
              type="button"
              aria-pressed={physics}
              disabled={physics && state === "loading"}
              onClick={() => onBackendChange("physics")}
              className={`${button} ${physics ? "bg-duck-600 border-duck-500 text-white" : "border-slate-700 text-slate-300 hover:bg-slate-800"}`}
            >
              {physics && state === "error" ? "Retry Physics Simulation" : "Physics Simulation"}
            </button>
          </div>

          {!physics && (
            <p className="simulation-hint w-full text-xs leading-4 text-slate-400 sm:w-auto sm:min-w-60 sm:flex-1">
              Select Physics Simulation to walk with a trained model.
            </p>
          )}

          {physics && (
            <>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={!ready || estopOn}
                  onClick={() => onPause(running)}
                  className={`${button} w-20 shrink-0 border-slate-600 bg-slate-800 hover:bg-slate-700`}
                >
                  {running ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  disabled={!ready || estopOn}
                  onClick={onReset}
                  className={`${button} shrink-0 border-slate-700 hover:bg-slate-800`}
                  title="Restore the starting pose and restart the walking model"
                >
                  Reset simulation
                </button>
              </div>
              {state !== "loading" && (
                <span
                  className="simulation-status flex w-full items-center text-xs leading-4 text-slate-400 sm:min-h-8 sm:w-auto sm:min-w-40 sm:flex-1"
                  role="status"
                  aria-live="polite"
                >
                  {statusLabel(state, controller, motion)}
                </span>
              )}
            </>
          )}
        </div>
        {ready && simulation && (
          <div className="simulation-stats flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-800/70 pt-2 text-[11px] text-slate-500 xl:ml-auto xl:shrink-0 xl:border-0 xl:pt-0">
            <span className="whitespace-nowrap">
              Simulation{" "}
              <span className="inline-block min-w-[5ch] tabular-nums text-slate-400">
                {simulation.realTimeFactor.toFixed(2)}×
              </span>
            </span>
            <span className="whitespace-nowrap">
              Inference{" "}
              <span className="inline-block min-w-[7ch] tabular-nums text-slate-400">
                {controller === "policy" ? `${simulation.inferenceMs.toFixed(1)} ms` : "—"}
              </span>
            </span>
            <span className="whitespace-nowrap">
              Time{" "}
              <span className="inline-block min-w-[6ch] tabular-nums text-slate-400">
                {simulation.simTime.toFixed(1)} s
              </span>
            </span>
          </div>
        )}
      </div>
      {physics && state === "loading" && (
        <Loading label="Loading Physics Simulation…" detail="First use may take a moment." />
      )}
      {physics && state === "error" && (
        <div role="alert" className="text-xs text-rose-300">
          Physics Simulation is unavailable. Please try again or switch to Animation.
        </div>
      )}
    </div>
  );
}
