// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Telemetry } from "../types";
import { Loading } from "./Loading";

interface Props {
  backend: "animation" | "physics";
  simulation: Telemetry["simulation"];
  motion?: string | null;
  switching: boolean;
  error: string | null;
  estopOn: boolean;
  onBackendChange: (backend: "animation" | "physics") => void;
  onPause: (paused: boolean) => void;
  onReset: () => void;
}

/** Kept outside the optional panels so Pause/Reset always remain accessible. */
export function SimulationPanel({
  backend,
  simulation,
  motion,
  switching,
  error,
  estopOn,
  onBackendChange,
  onPause,
  onReset,
}: Props) {
  const physics = backend === "physics";
  const state = switching ? "loading" : simulation?.state;
  const ready = physics && (state === "running" || state === "paused");
  const running = state === "running";
  const controller = simulation?.controller ?? "policy";
  const motionPlaying = controller === "motion";
  const poseEditing = controller === "pose";
  const failed = state === "error" || !!error;
  const button =
    "px-3 py-1.5 rounded text-xs border transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="shrink-0 px-3 py-2 border-b border-slate-800 bg-slate-950 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1" role="group" aria-label="Robot mode">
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

        {physics ? (
          <>
            {state !== "loading" && (
              <span className="text-xs text-slate-400" role="status" aria-live="polite">
                {state === "error"
                  ? "Unavailable"
                  : poseEditing
                    ? running
                      ? "Pose editing · walking model paused"
                      : "Paused · pose editing"
                    : motionPlaying
                      ? running
                        ? `Motion: ${motion ?? "playing"} · walking model paused`
                        : `Paused · motion: ${motion ?? "playing"}`
                      : running
                        ? "Running"
                        : "Paused"}
              </span>
            )}
            <button
              type="button"
              disabled={!ready || estopOn}
              onClick={() => onPause(running)}
              className={`${button} border-slate-600 bg-slate-800 hover:bg-slate-700`}
            >
              {running ? "Pause" : "Resume"}
            </button>
            <button
              type="button"
              disabled={!ready || estopOn}
              onClick={onReset}
              className={`${button} border-slate-700 hover:bg-slate-800`}
              title="Restore the starting pose and restart the walking model"
            >
              Reset simulation
            </button>
            {ready && simulation && (
              <span className="text-[11px] text-slate-500 tabular-nums sm:ml-auto">
                Simulation {simulation.realTimeFactor.toFixed(2)}× ·{" "}
                {controller === "policy" && (
                  <>Inference {simulation.inferenceMs.toFixed(1)} ms · </>
                )}
                Time {simulation.simTime.toFixed(1)} s
              </span>
            )}
          </>
        ) : (
          <span className="text-[11px] text-slate-500">
            Physics simulation with a trained walking model.
          </span>
        )}
      </div>
      {physics && state === "loading" && !failed && (
        <Loading label="Loading Physics Simulation…" detail="First use may take a moment." />
      )}
      {physics && failed && (
        <div role="alert" className="text-xs text-rose-300">
          Physics Simulation is unavailable. Please try again or switch to Animation.
        </div>
      )}
    </div>
  );
}
