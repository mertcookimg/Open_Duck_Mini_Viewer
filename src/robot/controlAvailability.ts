// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { SimulationStatus } from "../types";
import type { BackendKind } from "./backend";

interface ControlState {
  backend: BackendKind;
  estop: boolean;
  simulation?: SimulationStatus;
  switching?: boolean;
  error?: string | null;
}

/** Used both for rendering from sampled telemetry and for a live check just
 * before dispatch. Ignore the previous worker's frame while switching. */
export function controlAvailability({
  backend,
  estop,
  simulation,
  switching,
  error,
}: ControlState) {
  const physics = backend === "physics";
  let state: SimulationStatus["state"] | undefined;
  if (physics) {
    if (switching) state = "loading";
    else if (error) state = "error";
    else state = simulation?.state ?? "loading";
  }
  const simulationReady = state === "paused" || state === "running";
  const available = !estop && !switching;
  return {
    physics,
    state,
    simulation: simulationReady ? simulation : undefined,
    simulationReady,
    controller: simulationReady ? (simulation?.controller ?? "policy") : undefined,
    estopOn: estop,
    canDrive: available && (!physics || state === "running"),
    canEditPose: available && (!physics || simulationReady),
  };
}

export type ControlAvailability = ReturnType<typeof controlAvailability>;
