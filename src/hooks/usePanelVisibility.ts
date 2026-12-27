// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback } from "react";
import { allPanels, PANEL_PRESETS, parsePanels, type PanelKey } from "../layout/panels";
import { useLocalStorageState } from "./useLocalStorageState";

export function usePanelVisibility() {
  const [panels, setPanels] = useLocalStorageState(
    "open-duck-mini-viewer.panel-visibility",
    PANEL_PRESETS.Default,
    parsePanels,
  );
  const onToggle = useCallback(
    (key: PanelKey) => setPanels((prev) => ({ ...prev, [key]: !prev[key] })),
    [setPanels],
  );
  const onSetAll = useCallback((visible: boolean) => setPanels(allPanels(visible)), [setPanels]);
  return { panels, onToggle, onSetAll, onApplyPreset: setPanels };
}
