// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useLocalStorageState } from "../hooks/useLocalStorageState";
import { useScrollEdges } from "../hooks/useScrollEdges";
import {
  DEFAULT_COLUMNS,
  DEFAULT_ROWS,
  MIN_ROW_HEIGHT,
  MIN_COLUMN_WIDTH,
  panelLayout,
  parseColumns,
  parseRows,
  type PanelAnchor,
} from "../layout/panelSizes";
import { Resizer } from "./Resizer";

interface Props {
  left: ReactElement | null;
  viewer: ReactElement | null;
  right: ReactElement | null;
  painting: boolean;
  operator: boolean;
}

/** Measure the space below the toolbars, including changes caused by wrapping. */
function usePanelSpace() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  useLayoutEffect(() => {
    const element = ref.current!;
    const measure = () => {
      const { width, height } = element.getBoundingClientRect();
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, size };
}

export function PanelLayout({ left, viewer, right, painting, operator }: Props) {
  const { ref, size } = usePanelSpace();
  const [columns, setColumns] = useLocalStorageState(
    "open-duck-mini-viewer.column-widths",
    DEFAULT_COLUMNS,
    parseColumns,
  );
  const [rows, setRows] = useLocalStorageState(
    "open-duck-mini-viewer.row-heights",
    DEFAULT_ROWS,
    parseRows,
  );
  const [anchor, setAnchor] = useState<PanelAnchor>();
  const { stacked, available, viewerMinHeight, before, after, maxBefore, maxAfter } = panelLayout(
    { ...size, columns, rows, left: !!left, right: !!right, viewer: !!viewer, painting, operator },
    anchor,
  );
  const orientation = stacked ? "horizontal" : "vertical";
  const minSize = stacked ? MIN_ROW_HEIGHT : MIN_COLUMN_WIDTH;
  const resize = (side: "before" | "after", value: number) => {
    const first = side === "before";
    setAnchor(
      left && right ? { stacked, available, ...(first ? { after } : { before }) } : undefined,
    );
    if (stacked) setRows((prev) => ({ ...prev, [first ? "top" : "bottom"]: value }));
    else setColumns((prev) => ({ ...prev, [first ? "left" : "right"]: value }));
  };

  // Preserve the scene across layout changes, even when controls move.
  return (
    <div
      ref={ref}
      className={`flex-1 min-h-0 flex gap-2 p-3 overflow-x-hidden overflow-y-auto ${stacked ? "flex-col" : ""}`}
    >
      {left && (
        <SidePanels stacked={stacked} size={viewer ? before : undefined}>
          {left}
        </SidePanels>
      )}
      {left && viewer && (
        <Resizer
          key={`before-${orientation}`}
          orientation={orientation}
          label="Resize telemetry"
          size={before}
          min={minSize}
          max={maxBefore}
          onSize={(size) => resize("before", size)}
        />
      )}
      {viewer && (
        <main
          className="flex-1 min-w-0 bg-slate-900 rounded-lg overflow-hidden relative"
          style={{ minHeight: viewerMinHeight }}
        >
          {viewer}
        </main>
      )}
      {viewer && right && (
        <Resizer
          key={`after-${orientation}`}
          orientation={orientation}
          label="Resize controls"
          size={after}
          min={minSize}
          max={maxAfter}
          trailing
          onSize={(size) => resize("after", size)}
        />
      )}
      {/* Remount the controls when they relocate so a captured joystick
          releases its old position. Keyboard state belongs to the app. */}
      {right && (
        <SidePanels key={orientation} stacked={stacked} size={viewer ? after : undefined}>
          {right}
        </SidePanels>
      )}
    </div>
  );
}

function SidePanels({
  stacked,
  size,
  children,
}: {
  stacked: boolean;
  size?: number;
  children: ReactNode;
}) {
  const ref = useScrollEdges();
  return (
    <aside
      ref={ref}
      className={`scroll-edges min-w-0 overflow-y-auto ${size === undefined ? "flex-1" : "shrink-0"}`}
      style={stacked ? { height: size, minHeight: MIN_ROW_HEIGHT } : { width: size }}
    >
      <div className="flex flex-col gap-3">{children}</div>
    </aside>
  );
}
