// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { useEffect, useRef, useState } from "react";
import { createViewer, type Viewer } from "./createViewer";
import type { AxesState, InspectMode, ViewerProps, ViewerStatus } from "./types";
import { AxesPanel } from "./AxesPanel";
import { InspectPanel } from "./InspectPanel";
import { ViewerMenus } from "./ViewerMenu";
import { ViewControls } from "./ViewControls";
import { Loading } from "../Loading";

export function DuckViewer(props: ViewerProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const [status, setStatus] = useState<ViewerStatus>("loading");
  const [renderAttempt, setRenderAttempt] = useState(0);
  const [axes, setAxes] = useState<AxesState>({ world: false, body: false, joint: false });
  const [explode, setExplode] = useState(0);
  const [viewMode, setViewMode] = useState<InspectMode>("solid");
  const [lockPose, setLockPose] = useState(true);
  const [animate, setAnimate] = useState(false);

  // Feed committed React state to the current scene. A retry starts from the
  // same controls and telemetry without retaining any resources from it.
  const state = { ...props, axes, viewMode, explode, lockPose, animate };
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
    viewer.current?.update(state);
  });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    viewer.current = createViewer(mount, latest.current, setStatus);
    return () => {
      viewer.current?.dispose();
      viewer.current = null;
    };
  }, [renderAttempt]);

  return (
    <div className="viewer-scene relative w-full h-full min-h-0">
      <div ref={mountRef} className="w-full h-full" />

      <ViewControls
        onRotate={(a, e) => viewer.current?.camera.rotate(a, e)}
        onZoom={(f) => viewer.current?.camera.zoom(f)}
        onReset={() => viewer.current?.camera.reset()}
        onPreset={(p) => viewer.current?.camera.view(p)}
      />

      <ViewerMenus
        axes={<AxesPanel axes={axes} setAxes={setAxes} />}
        inspect={
          <InspectPanel
            viewMode={viewMode}
            setViewMode={setViewMode}
            explode={explode}
            setExplode={setExplode}
            lockPose={lockPose}
            setLockPose={setLockPose}
            animate={animate}
            setAnimate={setAnimate}
            physicsMode={!!props.basePose}
          />
        }
      />

      {status === "unavailable" && (
        <div
          className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-slate-900/95 p-4 text-center"
          role="status"
        >
          <div className="font-semibold text-slate-200">3D view unavailable</div>
          <p className="max-w-sm text-sm text-slate-400">
            Your browser could not start or maintain the 3D view. The other controls are still
            available.
          </p>
          <button
            className="rounded bg-slate-700 px-4 py-2 text-sm text-white hover:bg-slate-600"
            onClick={() => setRenderAttempt((attempt) => attempt + 1)}
          >
            Retry 3D
          </button>
        </div>
      )}
      {(status === "loading" || status === "missing") && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900/80 text-center p-4 pointer-events-none">
          {status === "loading" ? (
            <Loading label="Loading robot…" detail="Preparing the 3D view." />
          ) : (
            <div role="alert" className="text-rose-300 max-w-sm text-sm">
              <div className="font-semibold mb-1">Could not load the robot</div>
              <div className="text-slate-400">Check your connection and reload the page.</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
