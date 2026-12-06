// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Telemetry } from "../types";

export interface PoseOverridesState {
  enabled: boolean;
  setEnabled: (v: boolean) => void;
  overrides: Record<string, number>;
  /** Returns the latest draft, including edits before React's next render. */
  setOverride: (name: string, angleDeg: number) => Record<string, number>;
  getOverrides: () => Record<string, number>;
  clear: () => void;
  /** Apply the override map onto a telemetry frame, keeping shape intact. */
  apply: (tele: Telemetry | null) => Telemetry | null;
}

export function usePoseOverrides(tele: Telemetry | null): PoseOverridesState {
  const [enabled, setEnabled] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const draft = useRef(overrides);
  const getOverrides = useCallback(() => draft.current, []);
  const setOverride = useCallback((name: string, angleDeg: number) => {
    const next = { ...draft.current, [name]: angleDeg };
    draft.current = next;
    setOverrides(next);
    return next;
  }, []);
  const clear = useCallback(() => {
    if (Object.keys(draft.current).length) {
      draft.current = {};
      setOverrides(draft.current);
    }
    setEnabled(false);
  }, []);

  // Drop overrides for joints no longer present in telemetry.
  useEffect(() => {
    if (!tele) return;
    const names = new Set(tele.joints.map((j) => j.name));
    // Most frames have the same joints. Retain the draft identity instead of
    // scheduling another React render for every telemetry sample.
    if (Object.keys(draft.current).some((name) => !names.has(name))) {
      draft.current = Object.fromEntries(
        Object.entries(draft.current).filter(([name]) => names.has(name)),
      );
      setOverrides(draft.current);
    }
  }, [tele]);

  const apply = useMemo(
    () =>
      (frame: Telemetry | null): Telemetry | null => {
        if (!frame) return null;
        if (!enabled) return frame;
        return {
          ...frame,
          joints: frame.joints.map((j) =>
            Object.prototype.hasOwnProperty.call(overrides, j.name)
              ? { ...j, angle_deg: overrides[j.name] ?? j.angle_deg }
              : j,
          ),
        };
      },
    [enabled, overrides],
  );

  return useMemo(
    () => ({
      enabled,
      setEnabled,
      overrides,
      setOverride,
      getOverrides,
      clear,
      apply,
    }),
    [enabled, overrides, setOverride, getOverrides, clear, apply],
  );
}
