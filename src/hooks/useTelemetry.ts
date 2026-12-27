// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useReducer } from "react";
import { robot } from "../robot";
import type { Telemetry } from "../types";
import { initialSample, sampleTelemetry, TICK_HZ } from "./telemetryHistory";

export function useTelemetry() {
  const [sample, publish] = useReducer(sampleTelemetry, initialSample);
  useEffect(() => {
    let lastPublished: Telemetry | null = null;
    const interval = window.setInterval(() => {
      robot.advance();
      const next = robot.readTelemetry();
      // Paused commands can change the snapshot without advancing its clock.
      if (next === lastPublished) return;
      lastPublished = next;
      publish(next);
    }, 1000 / TICK_HZ);
    return () => window.clearInterval(interval);
  }, []);

  return sample;
}
