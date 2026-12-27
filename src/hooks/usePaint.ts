// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useState } from "react";
import { parseOverrides, randomVibrantHex, type ColorOverrides } from "../paint";
import { useLocalStorageState } from "./useLocalStorageState";

/** Selection is shared by the color panel and the paint toolbar. Only
 * a pick in paint mode or a color change should recolor the selected link. */
export function usePaint() {
  const [linkNames, setLinkNames] = useState<string[]>([]);
  const [linkDefaults, setLinkDefaults] = useState<ColorOverrides>({});
  const [selectedLink, selectLink] = useState<string | null>(null);
  const [hoveredLink, setHoveredLink] = useState<string | null>(null);
  const [paintMode, setPaintMode] = useState(false);
  const [paintColor, setPaintColor] = useState("#facc15");
  const [overrides, setOverrides] = useLocalStorageState<ColorOverrides>(
    "open-duck-mini-viewer.color-overrides",
    {},
    parseOverrides,
  );

  const setColor = useCallback(
    (link: string, hex: string) => {
      setOverrides((prev) => (prev[link] === hex ? prev : { ...prev, [link]: hex }));
    },
    [setOverrides],
  );
  const resetLink = useCallback(
    (link: string) => {
      setOverrides((prev) => {
        if (!Object.hasOwn(prev, link)) return prev;
        const next = { ...prev };
        delete next[link];
        return next;
      });
    },
    [setOverrides],
  );
  const resetAll = useCallback(() => setOverrides({}), [setOverrides]);
  const setAllColors = useCallback(
    (color: () => string) => {
      if (!linkNames.length) return;
      // Generate random colors once per click, outside any React state updater.
      setOverrides(Object.fromEntries(linkNames.map((name) => [name, color()])));
    },
    [linkNames, setOverrides],
  );
  const fill = useCallback((hex: string) => setAllColors(() => hex), [setAllColors]);

  const pickPart = (link: string | null) => {
    selectLink(link);
    if (paintMode && link) setColor(link, paintColor);
  };
  const changePaintColor = (hex: string) => {
    setPaintColor(hex);
    if (selectedLink) setColor(selectedLink, hex);
  };
  const exitPaint = useCallback(() => {
    setPaintMode(false);
    selectLink(null);
    setHoveredLink(null);
  }, []);

  useEffect(() => {
    if (!paintMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing) exitPaint();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paintMode, exitPaint]);

  return {
    linkNames,
    setLinkNames,
    linkDefaults,
    setLinkDefaults,
    selectedLink,
    selectLink,
    hoveredLink,
    setHoveredLink,
    overrides,
    setColor,
    resetLink,
    fill,
    resetAll,
    paintMode,
    paintColor,
    pickPart,
    changePaintColor,
    randomizeAll: () => setAllColors(randomVibrantHex),
    enterPaint: () => setPaintMode(true),
    exitPaint,
  };
}

export type PaintControls = ReturnType<typeof usePaint>;
