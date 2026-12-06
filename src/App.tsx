// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTelemetry } from "./hooks/useTelemetry";
import { useRobotControls } from "./hooks/useRobotControls";
import { usePanelVisibility } from "./hooks/usePanelVisibility";
import { useColorOverrides } from "./hooks/useColorOverrides";
import { MAX_SIDE_WIDTH, MIN_SIDE_WIDTH, useColumnWidths } from "./hooks/useColumnWidths";
import { MAX_ROW_HEIGHT, MIN_ROW_HEIGHT, useRowHeights } from "./hooks/useRowHeights";
import { useScrollEdges } from "./hooks/useScrollEdges";
import { fetchJointConfigs } from "./robot";
import type { JointConfig } from "./types";
import { StatusBar } from "./components/StatusBar";
import { JointTable } from "./components/JointTable";
import { JointTrendPanel } from "./components/JointTrendPanel";
import { ImuPanel } from "./components/ImuPanel";
import { BatteryGauge } from "./components/BatteryGauge";
import { ControlPanel } from "./components/ControlPanel";
import { DuckViewer } from "./components/viewer";
import { PoseEditorPanel } from "./components/PoseEditorPanel";
import { Loading } from "./components/Loading";
import { Help } from "./components/Help";
import { PanelVisibilityPicker } from "./components/PanelVisibilityPicker";
import { PaintToolbar } from "./components/PaintToolbar";
import { ColorPanel } from "./components/ColorPanel";
import { Resizer } from "./components/Resizer";
import { SimulationPanel } from "./components/SimulationPanel";

// Hue across the full circle, kept in a saturation/lightness band that
// reads as "colourful but not muddy or washed out" — used by the
// randomise-all-parts action.
function randomVibrantHex(): string {
  const h = Math.floor(Math.random() * 360);
  const s = 65 + Math.random() * 20; // 65–85 %
  const l = 50 + Math.random() * 15; // 50–65 %
  const sN = s / 100;
  const lN = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sN * Math.min(lN, 1 - lN);
  const f = (n: number) => {
    const c = lN - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export default function App() {
  const { tele, jointHistory } = useTelemetry();
  const [panels, setPanels] = usePanelVisibility();
  const hasLeftContent = panels.battery || panels.imu || panels.jointTrends || panels.jointTable;
  const hasRightContent = panels.poseEditor || panels.operator || panels.color || panels.help;
  const visibleSideCount = Number(hasLeftContent) + Number(hasRightContent);
  const {
    backend,
    physics,
    switchingBackend,
    simulationError,
    simulationReady,
    estopOn,
    controller,
    canDrive,
    canPlayMotion,
    canEditPose,
    velocity,
    pose,
    effectiveTele,
    lookMode,
    setLookMode,
    handleBackendChange,
    handleSimulationPause,
    handleSimulationReset,
    handleMotion,
    handleEstop,
    handlePoseEnabled,
    handlePoseOverride,
    handleClearPose,
    handleLook,
    handleCenter,
  } = useRobotControls(tele);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarHeight, setToolbarHeight] = useState(100);
  useEffect(() => {
    const toolbar = toolbarRef.current;
    if (!toolbar) return;
    const observer = new ResizeObserver(() =>
      setToolbarHeight(toolbar.getBoundingClientRect().height),
    );
    observer.observe(toolbar);
    return () => observer.disconnect();
  }, []);
  const [jointConfigs, setJointConfigs] = useState<JointConfig[]>([]);
  useEffect(() => {
    fetchJointConfigs()
      .then(setJointConfigs)
      .catch(() => {
        /* ignore */
      });
  }, []);

  // Share color overrides between viewer paint controls and ColorPanel.
  const [linkNames, setLinkNames] = useState<string[]>([]);
  const [linkDefaults, setLinkDefaults] = useState<Record<string, string>>({});
  const [selectedLink, setSelectedLink] = useState<string | null>(null);
  const [hoveredLink, setHoveredLink] = useState<string | null>(null);
  const [paintMode, setPaintMode] = useState(false);
  // Active paint colour. Click on a part → that part is painted with this
  // colour; dragging the picker afterwards live-updates whatever was last
  // painted. Default is the duck-yellow brand accent.
  const [paintColor, setPaintColor] = useState("#facc15");
  const [colorOverrides, setColorOverrides] = useColorOverrides();
  const [columnWidths, setColumnWidths] = useColumnWidths();
  // Fit visible panels without overwriting the user's saved column widths.
  const [viewportWidth, setViewportWidth] = useState(
    typeof window !== "undefined" ? window.innerWidth : 1280,
  );
  const [viewportHeight, setViewportHeight] = useState(
    typeof window !== "undefined" ? window.innerHeight : 800,
  );
  useEffect(() => {
    const onResize = () => {
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const NARROW_BREAKPOINT_PX = 640;
  const VIEWER_MIN_PX = 240;
  // Each visible side adds a 4 px resizer and two 8 px gaps to the 24 px padding.
  const LAYOUT_OVERHEAD_PX = 24 + 20 * visibleSideCount;
  const isNarrow =
    viewportWidth <
    Math.max(
      NARROW_BREAKPOINT_PX,
      panels.viewer ? VIEWER_MIN_PX + MIN_SIDE_WIDTH * visibleSideCount + LAYOUT_OVERHEAD_PX : 0,
    );
  const adjustLeftWidth = useCallback(
    (dx: number) =>
      setColumnWidths((w) => ({
        ...w,
        left: Math.max(MIN_SIDE_WIDTH, Math.min(MAX_SIDE_WIDTH, w.left + dx)),
      })),
    [setColumnWidths],
  );
  const adjustRightWidth = useCallback(
    (dx: number) =>
      setColumnWidths((w) => ({
        ...w,
        right: Math.max(MIN_SIDE_WIDTH, Math.min(MAX_SIDE_WIDTH, w.right - dx)),
      })),
    [setColumnWidths],
  );
  const [rowHeights, setRowHeights] = useRowHeights();
  const adjustTopHeight = useCallback(
    (dy: number) =>
      setRowHeights((h) => ({
        ...h,
        top: Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, h.top + dy)),
      })),
    [setRowHeights],
  );
  const adjustBottomHeight = useCallback(
    (dy: number) =>
      setRowHeights((h) => ({
        ...h,
        // Resizer below the viewer: dragging down shrinks the bottom
        // section (more viewer), so subtract dy.
        bottom: Math.max(MIN_ROW_HEIGHT, Math.min(MAX_ROW_HEIGHT, h.bottom - dy)),
      })),
    [setRowHeights],
  );
  const handleLinkNames = useCallback((names: string[]) => setLinkNames(names), []);
  const handleLinkDefaults = useCallback(
    (defaults: Record<string, string>) => setLinkDefaults(defaults),
    [],
  );

  const handlePickPart = useCallback(
    (link: string | null) => {
      setSelectedLink(link);
      if (link) setColorOverrides((prev) => ({ ...prev, [link]: paintColor }));
    },
    [paintColor, setColorOverrides],
  );
  const handleSetColor = useCallback(
    (link: string, hex: string) => setColorOverrides((prev) => ({ ...prev, [link]: hex })),
    [setColorOverrides],
  );
  const handleResetLink = useCallback(
    (link: string) =>
      setColorOverrides((prev) => {
        if (!(link in prev)) return prev;
        const next = { ...prev };
        delete next[link];
        return next;
      }),
    [setColorOverrides],
  );
  const handleSetAllColor = useCallback(
    (hex: string) => setColorOverrides(() => Object.fromEntries(linkNames.map((n) => [n, hex]))),
    [linkNames, setColorOverrides],
  );
  const handleRandomizeAll = useCallback(() => {
    setColorOverrides(() => Object.fromEntries(linkNames.map((n) => [n, randomVibrantHex()])));
  }, [linkNames, setColorOverrides]);
  // Picker / preset / hex changes: update paintColor and live-repaint the
  // last-clicked part so the user sees the colour change immediately.
  const handlePaintColorChange = useCallback(
    (hex: string) => {
      setPaintColor(hex);
      if (selectedLink) {
        setColorOverrides((prev) => ({ ...prev, [selectedLink]: hex }));
      }
    },
    [selectedLink, setColorOverrides],
  );
  const handleResetSelected = useCallback(() => {
    if (!selectedLink) return;
    setColorOverrides((prev) => {
      if (!(selectedLink in prev)) return prev;
      const next = { ...prev };
      delete next[selectedLink];
      return next;
    });
  }, [selectedLink, setColorOverrides]);
  const handleResetAll = useCallback(() => setColorOverrides({}), [setColorOverrides]);
  const exitPaint = useCallback(() => {
    setPaintMode(false);
    setSelectedLink(null);
  }, []);

  // Esc leaves paint mode — matches the "Esc cancels the current mode"
  // convention and saves a trip to the toolbar's Done button.
  useEffect(() => {
    if (!paintMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") exitPaint();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paintMode, exitPaint]);

  // Reserve each visible panel's minimum, then share the remaining width
  // according to saved sizes. Narrower layouts stack the panels instead.
  const effective = useMemo(() => {
    const minimum = MIN_SIDE_WIDTH * visibleSideCount;
    const leftExtra = hasLeftContent ? Math.max(0, columnWidths.left - MIN_SIDE_WIDTH) : 0;
    const rightExtra = hasRightContent ? Math.max(0, columnWidths.right - MIN_SIDE_WIDTH) : 0;
    const desiredExtra = leftExtra + rightExtra;
    const budget = Math.max(minimum, viewportWidth - VIEWER_MIN_PX - LAYOUT_OVERHEAD_PX);
    const scale = desiredExtra > 0 ? Math.min(1, (budget - minimum) / desiredExtra) : 0;
    return {
      left: hasLeftContent ? MIN_SIDE_WIDTH + Math.floor(leftExtra * scale) : 0,
      right: hasRightContent ? MIN_SIDE_WIDTH + Math.floor(rightExtra * scale) : 0,
    };
  }, [
    columnWidths,
    viewportWidth,
    hasLeftContent,
    hasRightContent,
    visibleSideCount,
    LAYOUT_OVERHEAD_PX,
  ]);

  // Paint tools can occupy 40% of the viewer; retain space for the camera controls.
  const VIEWER_MIN_VERT_PX = paintMode ? 320 : 250;
  const effectiveRows = useMemo(() => {
    const minimum = MIN_ROW_HEIGHT * visibleSideCount;
    const topExtra = hasLeftContent ? Math.max(0, rowHeights.top - MIN_ROW_HEIGHT) : 0;
    const bottomExtra = hasRightContent ? Math.max(0, rowHeights.bottom - MIN_ROW_HEIGHT) : 0;
    const desiredExtra = topExtra + bottomExtra;
    const budget = Math.max(
      minimum,
      viewportHeight - toolbarHeight - VIEWER_MIN_VERT_PX - LAYOUT_OVERHEAD_PX,
    );
    const scale = desiredExtra > 0 ? Math.min(1, (budget - minimum) / desiredExtra) : 0;
    return {
      top: hasLeftContent ? MIN_ROW_HEIGHT + Math.floor(topExtra * scale) : 0,
      bottom: hasRightContent ? MIN_ROW_HEIGHT + Math.floor(bottomExtra * scale) : 0,
    };
  }, [
    rowHeights,
    viewportHeight,
    toolbarHeight,
    hasLeftContent,
    hasRightContent,
    visibleSideCount,
    VIEWER_MIN_VERT_PX,
    LAYOUT_OVERHEAD_PX,
  ]);
  const leftAsideRef = useScrollEdges<HTMLElement>();
  const rightAsideRef = useScrollEdges<HTMLElement>();
  const sideColClass = "scroll-edges flex flex-col gap-3 overflow-y-auto";
  const leftStyle = panels.viewer ? { width: effective.left, flexShrink: 0 } : undefined;
  const rightStyle = panels.viewer ? { width: effective.right, flexShrink: 0 } : undefined;
  const sideExtraClass = panels.viewer ? "" : "flex-1 basis-0 min-w-0";

  const leftPanels = effectiveTele ? (
    <>
      {panels.battery && (
        <BatteryGauge battery={effectiveTele.battery} system={effectiveTele.system} />
      )}
      {panels.imu && <ImuPanel imu={effectiveTele.imu} feet={effectiveTele.feet} />}
      {panels.jointTrends && (
        <JointTrendPanel joints={effectiveTele.joints} history={jointHistory} />
      )}
      {panels.jointTable && <JointTable joints={effectiveTele.joints} />}
    </>
  ) : (
    <Loading />
  );

  const rightPanels = (
    <>
      {panels.operator && (
        <ControlPanel
          estopOn={estopOn}
          activeMotion={effectiveTele?.motion ?? null}
          vel={velocity.vel}
          onMove={velocity.onMove}
          onTurn={velocity.onTurn}
          onEstop={handleEstop}
          onMotion={handleMotion}
          physics={physics}
          driveDisabled={!canDrive}
          motionsDisabled={!canPlayMotion}
          motionPlaying={physics && controller === "motion"}
          inputEpoch={velocity.inputEpoch}
        />
      )}
      {panels.poseEditor && effectiveTele && (
        <PoseEditorPanel
          joints={effectiveTele.joints}
          jointConfigs={jointConfigs}
          enabled={pose.enabled}
          onEnabledChange={handlePoseEnabled}
          overrides={pose.overrides}
          onSetOverride={handlePoseOverride}
          onClearOverrides={handleClearPose}
          disabled={!canEditPose}
          physics={physics}
        />
      )}
      {panels.color && (
        <ColorPanel
          linkNames={linkNames}
          linkDefaults={linkDefaults}
          selectedLink={selectedLink}
          onSelectLink={setSelectedLink}
          colorOverrides={colorOverrides}
          onSetColor={handleSetColor}
          onResetLink={handleResetLink}
          onResetAll={handleResetAll}
          onSetAllColor={handleSetAllColor}
        />
      )}
      {panels.help && <Help />}
    </>
  );

  // 3D viewer + paint controls. Shared between desktop and narrow stack
  // layouts so the same DuckViewer instance hosts paint mode either way.
  // Always-visible "reset pose" affordance on the viewer so users can
  // drop back to live telemetry without locating the Pose Editor panel.
  // Disabled (rather than hidden) when there's nothing to reset, so the
  // button location is consistent and discoverable.
  const hasPoseChanges = pose.enabled || Object.keys(pose.overrides).length > 0;
  // "Center" only lights up once the duck has actually wandered off origin.
  const odom = effectiveTele?.odom;
  const hasWandered =
    !!odom &&
    (Math.abs(odom.x_m) > 0.01 || Math.abs(odom.y_m) > 0.01 || Math.abs(odom.yaw_deg) > 1);
  const viewerInner = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative flex-1 min-h-0">
        <DuckViewer
          joints={effectiveTele?.joints ?? []}
          imu={effectiveTele?.imu}
          odom={effectiveTele?.odom}
          feet={effectiveTele?.feet}
          basePose={physics ? effectiveTele?.basePose : undefined}
          animationPose={!physics && !pose.enabled ? effectiveTele?.animationPose : undefined}
          simulationTime={physics ? effectiveTele?.simulation?.simTime : undefined}
          footPositions={physics ? effectiveTele?.footPositions : undefined}
          colorOverrides={colorOverrides}
          onLinkNames={handleLinkNames}
          onLinkDefaults={handleLinkDefaults}
          paintMode={paintMode}
          selectedLink={selectedLink}
          onSelectLink={paintMode ? handlePickPart : setSelectedLink}
          onHoverLink={setHoveredLink}
          lookMode={lookMode && canEditPose}
          onLook={handleLook}
        />
        <button
          type="button"
          onClick={handleClearPose}
          disabled={!canEditPose || !hasPoseChanges}
          // Sits between the AxesPanel (top-left) and InspectPanel
          // (top-right). `left/right [4.5rem]` reserves enough room for
          // both panels collapsed; `mx-auto` keeps the button itself
          // centred in whatever band remains.
          className="absolute top-3 left-[4.5rem] right-[4.5rem] mx-auto z-20 w-fit px-2 py-1 rounded text-[11px] bg-slate-900/80 backdrop-blur border border-slate-700 text-slate-200 hover:bg-slate-800 shadow disabled:opacity-40 disabled:hover:bg-slate-900/80 disabled:cursor-not-allowed"
          title="Reset pose — clear overrides and resume live telemetry"
        >
          ↺ Home
        </button>
      </div>
      {paintMode ? (
        <PaintToolbar
          paintColor={paintColor}
          selectedLink={selectedLink}
          hoveredLink={hoveredLink}
          overrides={colorOverrides}
          onPaintColorChange={handlePaintColorChange}
          onRandomizeAll={handleRandomizeAll}
          onResetSelected={handleResetSelected}
          onResetAll={handleResetAll}
          onClose={exitPaint}
        />
      ) : (
        <div
          aria-label="Viewer tools"
          role="toolbar"
          className="shrink-0 flex flex-wrap justify-center gap-2 border-t border-slate-800 bg-slate-950 px-2 py-1.5"
        >
          <button
            type="button"
            onClick={() => setLookMode((v) => !v)}
            disabled={!canEditPose}
            className={`min-h-10 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs border disabled:opacity-40 disabled:cursor-not-allowed ${
              lookMode
                ? "bg-duck-600 hover:bg-duck-500 border-duck-500 text-white"
                : "bg-slate-900/80 hover:bg-slate-800 border-slate-700 text-slate-200"
            }`}
            title="Look mode — the duck's head follows your cursor"
          >
            👀 Look
          </button>
          <button
            type="button"
            onClick={() => setPaintMode(true)}
            className="min-h-10 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800"
            title="Enter paint mode — click parts to recolour them"
          >
            🎨 Paint
          </button>
          <button
            type="button"
            onClick={handleCenter}
            disabled={!hasWandered || (physics && !simulationReady)}
            className="min-h-10 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-slate-900 disabled:cursor-not-allowed"
            title="Center — bring the duck back to the middle of the grid without changing its pose"
          >
            🎯 Center
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="h-screen flex flex-col">
      <div ref={toolbarRef} className="shrink-0">
        <StatusBar mode={effectiveTele?.mode} battery={effectiveTele?.battery}>
          <PanelVisibilityPicker
            panels={panels}
            onToggle={(key) => setPanels((prev) => ({ ...prev, [key]: !prev[key] }))}
            onSetAll={(value) =>
              setPanels(
                (prev) =>
                  Object.fromEntries(Object.keys(prev).map((k) => [k, value])) as typeof prev,
              )
            }
            onApplyPreset={(preset) => setPanels(preset)}
          />
        </StatusBar>

        <SimulationPanel
          backend={backend}
          simulation={physics ? tele?.simulation : undefined}
          motion={physics ? tele?.motion : undefined}
          switching={switchingBackend}
          error={simulationError}
          estopOn={estopOn}
          onBackendChange={handleBackendChange}
          onPause={handleSimulationPause}
          onReset={handleSimulationReset}
        />
      </div>

      {isNarrow ? (
        <div className="flex-1 min-h-0 flex flex-col gap-2 p-3 overflow-x-hidden overflow-y-auto">
          {hasLeftContent && (
            <section
              ref={leftAsideRef}
              className={`scroll-edges flex flex-col gap-3 overflow-y-auto ${panels.viewer ? "shrink-0" : "flex-1"}`}
              style={panels.viewer ? { height: effectiveRows.top } : { minHeight: MIN_ROW_HEIGHT }}
            >
              {leftPanels}
            </section>
          )}
          {hasLeftContent && panels.viewer && (
            <Resizer orientation="horizontal" onDelta={adjustTopHeight} />
          )}
          {panels.viewer && (
            <main
              className="flex-1 bg-slate-900 rounded-lg overflow-hidden relative"
              style={{ minHeight: VIEWER_MIN_VERT_PX }}
            >
              {viewerInner}
            </main>
          )}
          {hasRightContent && panels.viewer && (
            <Resizer orientation="horizontal" onDelta={adjustBottomHeight} />
          )}
          {hasRightContent && (
            <section
              ref={rightAsideRef}
              className={`scroll-edges flex flex-col gap-3 overflow-y-auto ${panels.viewer ? "shrink-0" : "flex-1"}`}
              style={
                panels.viewer ? { height: effectiveRows.bottom } : { minHeight: MIN_ROW_HEIGHT }
              }
            >
              {rightPanels}
            </section>
          )}
        </div>
      ) : (
        <div className="flex-1 flex gap-2 p-3 overflow-hidden">
          {/* Left column — telemetry */}
          {hasLeftContent && (
            <aside
              ref={leftAsideRef}
              className={`${sideColClass} ${sideExtraClass}`}
              style={leftStyle}
            >
              {leftPanels}
            </aside>
          )}

          {hasLeftContent && panels.viewer && <Resizer onDelta={adjustLeftWidth} />}

          {/* Centre — 3D viewer */}
          {panels.viewer && (
            <main className="flex-1 min-w-0 bg-slate-900 rounded-lg overflow-hidden relative">
              {viewerInner}
            </main>
          )}

          {hasRightContent && panels.viewer && <Resizer onDelta={adjustRightWidth} />}

          {/* Right column — controls */}
          {hasRightContent && (
            <aside
              ref={rightAsideRef}
              className={`${sideColClass} ${sideExtraClass}`}
              style={rightStyle}
            >
              {rightPanels}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
