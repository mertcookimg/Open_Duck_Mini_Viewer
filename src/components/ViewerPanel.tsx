// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { PaintControls } from "../hooks/usePaint";
import type { RobotControls } from "../hooks/useRobotControls";
import { DuckViewer } from "./viewer/DuckViewer";
import { PaintToolbar } from "./PaintToolbar";

/** Adapt the active backend's frame and editing state to the 3D scene. */
export function ViewerPanel({
  controls,
  paint,
}: {
  controls: RobotControls;
  paint: PaintControls;
}) {
  const {
    availability: { physics, canEditPose, simulationReady },
    pose,
    effectiveTele,
    lookMode,
    setLookRequested,
    handleLook,
    handleClearPose,
    handleCenter,
  } = controls;
  const {
    overrides: colorOverrides,
    setLinkNames,
    setLinkDefaults,
    selectedLink,
    pickPart,
    hoveredLink,
    setHoveredLink,
    paintMode,
    paintColor,
    changePaintColor,
    randomizeAll,
    resetLink,
    resetAll,
    enterPaint,
    exitPaint,
  } = paint;

  const hasPoseChanges = pose.enabled || Object.keys(pose.overrides).length > 0;
  const odom = effectiveTele?.odom;
  const hasWandered =
    !!odom &&
    (Math.abs(odom.x_m) > 0.01 || Math.abs(odom.y_m) > 0.01 || Math.abs(odom.yaw_deg) > 1);
  return (
    <div className="viewer-panel flex h-full min-h-0 flex-col">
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
          onLinkNames={setLinkNames}
          onLinkDefaults={setLinkDefaults}
          paintMode={paintMode}
          selectedLink={selectedLink}
          onSelectLink={pickPart}
          onHoverLink={setHoveredLink}
          lookMode={lookMode}
          onLook={handleLook}
        />
        <button
          type="button"
          onClick={handleClearPose}
          disabled={!canEditPose || !hasPoseChanges}
          // Reserve room for the Axes and Inspect buttons on narrow screens.
          className="absolute top-2 h-9 left-[4.5rem] right-[4.5rem] mx-auto z-20 w-fit px-2 py-1 rounded text-[11px] bg-slate-900/80 backdrop-blur border border-slate-700 text-slate-200 hover:bg-slate-800 shadow disabled:opacity-40 disabled:hover:bg-slate-900/80 disabled:cursor-not-allowed"
          title="Reset pose — clear overrides and resume live telemetry"
        >
          ↺ Home
        </button>
      </div>
      {paintMode ? (
        <PaintToolbar
          canPaintAll={paint.linkNames.length > 0}
          paintColor={paintColor}
          selectedLink={selectedLink}
          hoveredLink={hoveredLink}
          overrides={colorOverrides}
          onPaintColorChange={changePaintColor}
          onRandomizeAll={randomizeAll}
          onResetSelected={() => selectedLink && resetLink(selectedLink)}
          onResetAll={resetAll}
          onClose={exitPaint}
        />
      ) : (
        <div
          aria-label="Viewer tools"
          role="toolbar"
          className="viewer-tools shrink-0 flex flex-wrap justify-center gap-2 border-t border-slate-800 bg-slate-950 px-2 py-1.5"
        >
          <button
            type="button"
            aria-pressed={lookMode}
            onClick={() => setLookRequested((v) => !v)}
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
            onClick={enterPaint}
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
}
