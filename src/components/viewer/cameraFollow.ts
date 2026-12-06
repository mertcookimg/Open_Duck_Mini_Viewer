// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { Vector3, type Camera } from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

type FollowControls = Pick<OrbitControls, "target" | "target0" | "position0" | "update">;

/** Move the current and reset views with the robot, preserving the user's orbit. */
export class CameraFollow {
  private previous = new Vector3();
  private delta = new Vector3();

  /** A camera fit already accounts for this position; do not apply it twice. */
  rebase(x: number, z: number): void {
    this.previous.set(x, 0, z);
  }

  update(camera: Camera, controls: FollowControls, x: number, z: number): boolean {
    this.delta.set(x - this.previous.x, 0, z - this.previous.z);
    if (this.delta.lengthSq() <= 1e-10) return false;
    camera.position.add(this.delta);
    controls.target.add(this.delta);
    // OrbitControls.reset() uses these saved world coordinates. Moving only
    // the live camera would send Reset back to the robot's old location.
    controls.position0.add(this.delta);
    controls.target0.add(this.delta);
    controls.update();
    this.rebase(x, z);
    return true;
  }
}
