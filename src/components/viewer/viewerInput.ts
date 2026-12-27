// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { LookTarget } from "../../types";
import * as THREE from "three";
import { PaintTapTracker } from "./paintGesture";
import { pickPaintHit } from "./paintPicking";
import { lookAnglesInRobotFrame } from "./lookTarget";
import type { RobotRig } from "./robotRig";
import type { RobotMeshes } from "./robotMeshes";
import type { ViewerProps } from "./types";

/** Share a camera ray between paint picking and pointer-driven gaze. */
export function bindViewerInput(
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  meshes: RobotMeshes,
  getRig: () => RobotRig | null,
  getState: () => ViewerProps,
  invalidate: () => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  const ndc = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  let hover: string | null = null;

  function refresh() {
    const state = getState();
    canvas.style.cursor = state.paintMode ? "crosshair" : "";
    if (!state.paintMode && hover !== null) {
      hover = null;
      state.onHoverLink?.(null);
    }
    meshes.highlight(state.paintMode ? (state.selectedLink ?? null) : null, hover);
  }

  function setHoverLink(link: string | null) {
    if (link === hover) return;
    hover = link;
    getState().onHoverLink?.(hover);
    refresh();
    invalidate();
  }

  function pickLinkAt(clientX: number, clientY: number, pointerType: string): string | null {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const hit = pickPaintHit((dx, dy) => {
      const px = clientX + dx - rect.left;
      const py = clientY + dy - rect.top;
      if (px < 0 || py < 0 || px > rect.width || py > rect.height) return null;
      ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      return meshes.pick(raycaster);
    }, pointerType);
    return hit?.link ?? null;
  }
  const paintTap = new PaintTapTracker();
  let pressedLink: string | null = null;
  let lookTouch: number | null = null;
  const onPointerDown = (e: PointerEvent) => {
    const { paintMode, lookMode } = getState();
    // A second finger hands the gesture to the camera through the final lift.
    // Defer a stationary tap until release so a pinch emits no gaze command.
    if (e.pointerType === "touch") {
      lookTouch = e.isPrimary && lookMode && !paintMode ? e.pointerId : null;
    }
    // Synchronous picking and outline creation can delay pointerup delivery.
    paintTap.begin(e, !!paintMode, e.timeStamp);
    pendingMove = null;
    pressedLink = paintTap.isTapCandidate ? pickLinkAt(e.clientX, e.clientY, e.pointerType) : null;
    if (paintMode) setHoverLink(pressedLink);
  };
  const onPointerUp = (e: PointerEvent) => {
    const link = pressedLink;
    const tapped = paintTap.finish(e, e.timeStamp);
    pressedLink = null;
    // Commit the previewed part even if the robot moved during the tap.
    // Missing a thin part must not clear the selection used by the palette.
    if (getState().paintMode && tapped && link) getState().onSelectLink?.(link);
    if (lookTouch === e.pointerId) {
      lookTouch = null;
      pendingMove = null;
      reportLook(e.clientX, e.clientY);
    }
  };
  const onPointerCancel = (e: PointerEvent) => {
    paintTap.cancel(e.pointerId);
    if (lookTouch === e.pointerId) lookTouch = null;
    pressedLink = null;
    pendingMove = null;
    setHoverLink(null);
  };

  // Gaze-follow: project the cursor onto the plane at head depth and
  // express the direction from the head to that point as yaw/pitch in the
  // robot's frame. The URDF is x-forward / z-up; after the zUp conversion
  // the robot faces scene +x and positive head yaw swings +x toward -z.
  // Working in world space keeps this correct from any camera angle.
  const headWorld = new THREE.Vector3();
  const lookVec = new THREE.Vector3();
  const computeLookTarget = (clientX: number, clientY: number): LookTarget | null => {
    const rig = getRig();
    if (!rig) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    rig.head.getWorldPosition(headWorld);
    const dist = camera.position.distanceTo(headWorld);
    lookVec
      .copy(raycaster.ray.direction)
      .multiplyScalar(dist)
      .add(raycaster.ray.origin)
      .sub(headWorld);
    // Cursor hovering on the head itself → degenerate direction. Look at
    // the camera instead: pointing at the duck means "look at me".
    if (lookVec.length() < 0.08) lookVec.copy(camera.position).sub(headWorld);
    return lookAnglesInRobotFrame(lookVec, rig.robot);
  };
  function reportLook(x: number, y: number) {
    const state = getState();
    if (!state.lookMode || state.paintMode) return;
    const target = computeLookTarget(x, y);
    if (target) state.onLook?.(target);
  }

  // Hover preview + gaze: re-evaluate on every pointermove (rAF-throttled)
  // so paint mode shows exactly which part will be picked and look mode
  // tracks the cursor without flooding the robot with commands.
  let pendingMove: { x: number; y: number; pointerType: string } | null = null;
  let moveRaf = 0;
  const flushHover = () => {
    moveRaf = 0;
    if (!pendingMove) return;
    const { x, y, pointerType } = pendingMove;
    pendingMove = null;
    if (getState().paintMode) {
      setHoverLink(paintTap.isTapCandidate ? pressedLink : pickLinkAt(x, y, pointerType));
    }
    reportLook(x, y);
  };
  const onPointerMove = (e: PointerEvent) => {
    paintTap.move(e);
    if (!paintTap.isTapCandidate) pressedLink = null;
    const { paintMode, lookMode } = getState();
    if (!paintMode && !lookMode) return;
    if (e.pointerType === "touch" && !paintMode && e.pointerId !== lookTouch) return;
    pendingMove = { x: e.clientX, y: e.clientY, pointerType: e.pointerType };
    if (!moveRaf) moveRaf = requestAnimationFrame(flushHover);
  };
  const onPointerLeave = () => {
    pendingMove = null;
    setHoverLink(null);
  };
  canvas.addEventListener("pointerdown", onPointerDown, { signal });
  canvas.addEventListener("pointerup", onPointerUp, { signal });
  canvas.addEventListener("pointercancel", onPointerCancel, { signal });
  canvas.addEventListener("lostpointercapture", onPointerCancel, { signal });
  canvas.addEventListener("pointermove", onPointerMove, { signal });
  canvas.addEventListener("pointerleave", onPointerLeave, { signal });
  return {
    refresh,
    dispose() {
      controller.abort();
      if (moveRaf) cancelAnimationFrame(moveRaf);
      if (hover !== null) getState().onHoverLink?.(null);
    },
  };
}
