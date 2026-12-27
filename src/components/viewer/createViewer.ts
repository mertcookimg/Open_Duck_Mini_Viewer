// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import * as THREE from "three";
import { createSceneDisposer } from "./sceneDisposal";
import { createViewerCamera, type ViewApi } from "./viewerCamera";
import { bindViewerInput } from "./viewerInput";
import { createViewerMotion } from "./viewerMotion";
import { loadRobot } from "./loadRobot";
import { createAxes, createRobotRig, type RobotRig } from "./robotRig";
import { RobotMeshes } from "./robotMeshes";
import { VisualFrameTracker } from "./visualFrame";
import type { ViewerState, ViewerStatus } from "./types";

export interface Viewer {
  camera: ViewApi;
  update(state: ViewerState): void;
  dispose(): void;
}

function createScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1220);
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.position.set(3, 6, 4);
  const fill = new THREE.DirectionalLight(0xfde68a, 0.25);
  fill.position.set(-3, 2, -2);
  scene.add(sun, fill);
  return scene;
}

/** Own one WebGL context and everything tied to its lifetime. */
export function createViewer(
  mount: HTMLElement,
  initial: ViewerState,
  setStatus: (status: ViewerStatus) => void,
): Viewer | null {
  setStatus("loading");
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true });
  } catch (error) {
    console.warn("3D viewer could not start", error);
    setStatus("unavailable");
    return null;
  }
  // Cap rendering cost on dense mobile screens while keeping CSS dimensions.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const canvas = renderer.domElement;
  mount.appendChild(canvas);
  canvas.style.outline = "none";

  let state = initial;
  let rig: RobotRig | null = null;
  let contextLost = false;
  let assetsReady = false;
  let meshesDirty = false;
  let frame: number | null = null;
  let animateStart = performance.now();
  const tracker = new VisualFrameTracker();
  const scene = createScene();
  const disposeScene = createSceneDisposer();
  const orbit = createViewerCamera(canvas, invalidate, fit);
  const { camera } = orbit;
  const motion = createViewerMotion(scene, orbit.follow);
  const worldAxes = createAxes(0.25);
  worldAxes.rotation.x = -Math.PI / 2;
  scene.add(worldAxes);
  const meshes = new RobotMeshes();
  const input = bindViewerInput(
    canvas,
    camera,
    meshes,
    () => rig,
    () => state,
    invalidate,
  );

  function onContextLost(event: Event) {
    event.preventDefault();
    contextLost = true;
    setStatus("unavailable");
  }
  canvas.addEventListener("webglcontextlost", onContextLost);

  function fit() {
    // Assets may finish while the viewer is collapsed. Retry on resize.
    if (!assetsReady || !rig || contextLost || mount.clientWidth <= 0 || mount.clientHeight <= 0)
      return;
    if (!motion.prepareFit(rig.robot, state)) return;
    orbit.fit(motion.tilt, motion.origin.position);
    setStatus("ready");
  }

  const stopLoading = loadRobot(
    {
      onRobot(robot) {
        motion.attach(robot, state);
        rig = createRobotRig(robot);
        rig.setAxes(state.axes);
      },
      onMeshes(complete) {
        meshesDirty = true;
        assetsReady = complete;
        fit();
        invalidate();
      },
      onError() {
        assetsReady = false;
        if (!contextLost) setStatus("missing");
      },
    },
    disposeScene,
  );

  function resize() {
    const { clientWidth: width, clientHeight: height } = mount;
    if (width <= 0 || height <= 0 || contextLost) return;
    renderer.setSize(width, height, true);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fit();
    invalidate();
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(mount);

  // Coalesce telemetry, controls, asset arrivals and resize into one draw.
  // Only animations, floor handoffs and fading prints sustain their own loop.
  function invalidate() {
    if (frame === null && !contextLost) frame = requestAnimationFrame(draw);
  }

  function draw() {
    if (contextLost) return;
    if (rig && meshesDirty) {
      meshesDirty = false;
      meshes.capture(rig.robot, state);
      if (assetsReady) meshes.publishPalette(state);
      input.refresh();
    }
    const now = performance.now();
    const factor = state.animate
      ? 0.5 - 0.5 * Math.cos(((now - animateStart) * Math.PI) / 2000)
      : state.explode;
    const transitioning = motion.applyFrame(state, rig, meshes, factor, now / 1000);
    renderer.render(scene, camera);
    frame = null;
    if (state.animate || transitioning) invalidate();
  }

  function update(next: ViewerState) {
    const prev = state;
    state = next;
    orbit.setTouchLook(!!next.lookMode && !next.paintMode);
    if (motion.observeClock(next)) invalidate();
    if (tracker.hasChanged(next)) invalidate();
    if (next.axes !== prev.axes) {
      worldAxes.visible = next.axes.world;
      rig?.setAxes(next.axes);
      invalidate();
    }
    if (next.viewMode !== prev.viewMode) {
      meshes.setMode(next.viewMode);
      invalidate();
    }
    if (next.colorOverrides !== prev.colorOverrides) {
      meshes.setColors(next.colorOverrides);
      invalidate();
    }
    if (next.paintMode !== prev.paintMode || next.selectedLink !== prev.selectedLink) {
      input.refresh();
      invalidate();
    }
    if (next.animate && !prev.animate) animateStart = performance.now();
    if (
      next.animate !== prev.animate ||
      next.explode !== prev.explode ||
      next.lockPose !== prev.lockPose
    )
      invalidate();
  }

  worldAxes.visible = initial.axes.world;
  input.refresh();
  update(initial);

  return {
    camera: orbit.api,
    update,
    dispose() {
      stopLoading();
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", onContextLost);
      input.dispose();
      motion.dispose();
      orbit.dispose();
      disposeScene(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
