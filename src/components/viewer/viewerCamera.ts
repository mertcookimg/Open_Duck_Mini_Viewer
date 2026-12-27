// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { applyCameraPreset, CAMERA_PRESETS, type CameraPreset } from "./cameraPreset";
import { CameraFollow } from "./cameraFollow";
import { D2R } from "./config";
import { canUseShortcut } from "../../keyboard";

export interface ViewApi {
  rotate(azimuthDeg: number, elevationDeg: number): void;
  zoom(factor: number): void;
  reset(): void;
  view(preset: CameraPreset): void;
}

function bindShortcuts(api: ViewApi) {
  const onKey = (e: KeyboardEvent) => {
    if (!canUseShortcut(e)) return;
    const step = e.shiftKey ? 15 : 5;
    switch (e.key) {
      case "ArrowLeft":
        api.rotate(-step, 0);
        e.preventDefault();
        break;
      case "ArrowRight":
        api.rotate(step, 0);
        e.preventDefault();
        break;
      case "ArrowUp":
        api.rotate(0, -step);
        e.preventDefault();
        break;
      case "ArrowDown":
        api.rotate(0, step);
        e.preventDefault();
        break;
      case "+":
      case "=":
        api.zoom(0.9);
        break;
      case "-":
      case "_":
        api.zoom(1.1);
        break;
      case "0":
      case "Home":
        api.reset();
        e.preventDefault();
        break;
      default: {
        const preset = CAMERA_PRESETS.find(({ key }) => key === e.key);
        if (preset) api.view(preset.name);
      }
    }
  };
  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}

/** Own the orbit, its reset position and all forms of user camera input together. */
export function createViewerCamera(
  canvas: HTMLCanvasElement,
  invalidate: () => void,
  refit: () => void,
) {
  const cameraFollow = new CameraFollow();
  let userHasInteracted = false;
  const onStart = () => {
    userHasInteracted = true;
  };
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  camera.position.set(1, 0.7, 1);
  // Damping OFF: programmatic camera moves apply instantly without
  // OrbitControls smoothing the change away.
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.addEventListener("change", invalidate);
  controls.target.set(0, 0.1, 0);
  controls.update();
  controls.addEventListener("start", onStart);
  const api: ViewApi = {
    rotate(azimDeg, elevDeg) {
      userHasInteracted = true;
      const offset = camera.position.clone().sub(controls.target);
      const sph = new THREE.Spherical().setFromVector3(offset);
      sph.theta -= azimDeg * D2R;
      sph.phi -= elevDeg * D2R;
      sph.phi = Math.max(0.05, Math.min(Math.PI - 0.05, sph.phi));
      offset.setFromSpherical(sph);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    },
    zoom(factor) {
      userHasInteracted = true;
      const offset = camera.position.clone().sub(controls.target);
      offset.multiplyScalar(factor);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    },
    reset() {
      userHasInteracted = false;
      controls.reset();
      refit();
    },
    view(preset) {
      userHasInteracted = true;
      applyCameraPreset(camera.position, controls.target, preset);
      controls.update();
    },
  };
  const unbind = bindShortcuts(api);

  // Mobile layout can settle after the assets load. Keep fitting on resize
  // until a manual orbit, zoom or preset. Reset restores automatic fitting.
  function fit(target: THREE.Object3D, origin: THREE.Vector3) {
    if (userHasInteracted) return;
    const worldBox = new THREE.Box3().setFromObject(target);
    const size = worldBox.getSize(new THREE.Vector3());
    const center = worldBox.getCenter(new THREE.Vector3());
    // Fit both axes with padding so narrow viewports do not crop the robot.
    const radius = Math.max(size.x, size.y, size.z, 0.05);
    const vFov = (camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const fitFov = Math.min(vFov, hFov);
    const FRAMING = 1.2;
    const distance = (radius / Math.sin(fitFov / 2)) * FRAMING;

    const dir = new THREE.Vector3(0.7, 0.4, 0.7).normalize();
    controls.target.copy(center);
    camera.position.copy(center).addScaledVector(dir, distance);
    camera.near = Math.max(0.001, distance / 200);
    camera.far = distance * 200;
    camera.updateProjectionMatrix();
    controls.update();
    controls.saveState(); // .reset() returns to the most recent fit
    cameraFollow.rebase(origin.x, origin.z);
  }

  return {
    api,
    camera,
    fit,
    setTouchLook(enabled: boolean) {
      // Keep OrbitControls tracking both contacts for pinch zoom and pan.
      controls.touches.ONE = enabled ? null : THREE.TOUCH.ROTATE;
    },
    follow(x: number, z: number) {
      return cameraFollow.update(camera, controls, x, z);
    },
    dispose() {
      unbind();
      controls.removeEventListener("start", onStart);
      controls.removeEventListener("change", invalidate);
      controls.dispose();
    },
  };
}
