// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { LoadingManager, type Object3D } from "three";
import URDFLoader, { type URDFRobot } from "urdf-loader";

// Vite's base URL also works under a GitHub Pages project subpath.
const PACKAGE_BASE = `${import.meta.env.BASE_URL}assets/open_duck_mini_v2`;

interface LoadEvents {
  onRobot(robot: URDFRobot): void;
  onMeshes(complete: boolean): void;
  onError(): void;
}

/** A load belongs to one viewer, even if Three shares the underlying STL requests. */
export function loadRobot(events: LoadEvents, dispose: (object: Object3D) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  const manager = new LoadingManager();
  const loader = new URDFLoader(manager);
  loader.fetchOptions = { signal };
  loader.packages = PACKAGE_BASE;
  type AttachMesh = Parameters<URDFLoader["loadMeshCb"]>[2];
  const pending = new Map<string, AttachMesh[]>();
  let failed = false;

  function fail() {
    if (signal.aborted || failed) return;
    failed = true;
    events.onError();
  }
  manager.onError = fail;

  // URDF parsing requests every instance synchronously. Three shares the
  // download, but would otherwise parse and upload the same STL for each one.
  loader.loadMeshCb = (url, meshManager, done) => {
    const waiting = pending.get(url);
    if (waiting) {
      waiting.push(done);
      return;
    }
    const instances = [done];
    pending.set(url, instances);
    loader.defaultMeshLoader(url, meshManager, (object, error) => {
      pending.delete(url);
      if (signal.aborted) {
        if (object) dispose(object);
        return;
      }
      if (error || !object) {
        fail();
        return;
      }
      // Each URDF parent needs its own transform and material. Clone before
      // attaching the original, since attachment assigns the part's material.
      for (const attach of instances.slice(1)) attach(object.clone());
      done(object);
      events.onMeshes(!failed && pending.size === 0);
    });
  };
  loader.load(
    `${PACKAGE_BASE}/robot.urdf`,
    (robot) => {
      if (signal.aborted) {
        dispose(robot);
        return;
      }
      events.onRobot(robot);
      events.onMeshes(!failed && pending.size === 0);
    },
    undefined,
    (error) => {
      if (signal.aborted) return;
      console.error("URDF load failed", error);
      fail();
    },
  );

  // The URDF fetch is cancellable. Already requested STLs can outlive the scene.
  return () => controller.abort();
}
