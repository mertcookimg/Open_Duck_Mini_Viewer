// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Telemetry } from "../types";

export const TICK_HZ = 30;
const HISTORY_LIMIT = TICK_HZ * 6;
export type JointPoint = { t: number; angleDeg: number };
export type JointHistory = Record<string, JointPoint[]>;

interface Sample {
  tele: Telemetry | null;
  jointHistory: JointHistory;
}

export const initialSample: Sample = { tele: null, jointHistory: {} };

/** Update telemetry even on pause (e.g. controller changes), without
 * adding duplicate points or joining traces from different clocks. */
export function sampleTelemetry(previous: Sample, tele: Telemetry): Sample {
  const last = previous.tele;
  if (last === tele) return previous;
  const sameClock = last && !!last.simulation === !!tele.simulation;
  if (sameClock && last.t === tele.t) return { tele, jointHistory: previous.jointHistory };

  const history = sameClock && tele.t > last.t ? previous.jointHistory : {};
  const jointHistory: JointHistory = {};
  for (const joint of tele.joints) {
    const points = history[joint.name]?.slice(1 - HISTORY_LIMIT) ?? [];
    points.push({ t: tele.t, angleDeg: joint.angle_deg });
    jointHistory[joint.name] = points;
  }
  for (const [name, points] of Object.entries(history)) {
    // Keep a short trace if a joint temporarily disappears.
    if (!Object.hasOwn(jointHistory, name)) jointHistory[name] = points.slice(-TICK_HZ);
  }
  return { tele, jointHistory };
}
