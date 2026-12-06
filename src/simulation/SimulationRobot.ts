// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command, Telemetry } from "../types";
import type { WorkerRequest, WorkerResponse } from "./protocol";

/** Main-thread adapter; both physical controllers run on one worker clock. */
export class SimulationRobot {
  private worker: Worker | null = null;
  private telemetry: Telemetry;
  private rejectReady: ((reason: Error) => void) | null = null;
  private disposed = false;
  private failed = false;
  private timeout: ReturnType<typeof setTimeout> | undefined;

  constructor(initial: Telemetry) {
    this.telemetry = {
      ...initial,
      mode: initial.mode === "estop" ? "estop" : "idle",
      battery: null,
      system: null,
      motion: null,
      animationPose: null,
      joints: initial.joints.map((joint) => ({ ...joint, temperature_c: null })),
      simulation: {
        state: "loading",
        controller: "policy",
        message: "Loading walking model…",
        realTimeFactor: 0,
        inferenceMs: 0,
        inferenceCount: 0,
        simTime: 0,
      },
    };
  }

  initialize(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.rejectReady = reject;
      try {
        this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
        this.worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
          if (this.disposed || this.failed) return;
          if (data.type === "snapshot") this.telemetry = data.telemetry;
          else if (data.type === "progress") this.updateStatus("loading", data.message);
          else if (data.type === "ready") {
            clearTimeout(this.timeout);
            this.rejectReady = null;
            resolve();
          } else if (data.type === "error") this.fail(data.message);
        };
        this.worker.onerror = (event) => {
          event.preventDefault();
          this.fail(event.message || "The walking simulation could not start.");
        };
        this.timeout = setTimeout(() => this.fail("Loading timed out. Please retry."), 120_000);
        window.addEventListener("blur", this.suspend);
        document.addEventListener("visibilitychange", this.onVisibility);
        this.post({
          type: "initialize",
          assetRoot: new URL(
            import.meta.env.BASE_URL + "simulation/open-duck-v2/",
            document.baseURI,
          ).href,
        });
        if (document.hidden) this.suspend();
      } catch (error) {
        this.fail(error instanceof Error ? error.message : String(error));
      }
    });
  }

  private updateStatus(state: NonNullable<Telemetry["simulation"]>["state"], message?: string) {
    this.telemetry = {
      ...this.telemetry,
      simulation: { ...this.telemetry.simulation!, state, message },
    };
  }

  private fail(message: string) {
    // Keep diagnostics available to contributors without exposing paths in the UI.
    console.error("Physics Simulation failed:", message);
    this.failed = true;
    clearTimeout(this.timeout);
    this.worker?.terminate();
    this.worker = null;
    this.telemetry = { ...this.telemetry, mode: "error" };
    this.updateStatus("error", message);
    this.rejectReady?.(new Error(message));
    this.rejectReady = null;
  }

  private post(message: WorkerRequest) {
    this.worker?.postMessage(message);
  }

  private suspend = () => {
    this.applyCommand({ kind: "velocity", vx: 0, vy: 0, wz: 0 });
    this.applyCommand({ kind: "simulation_pause", paused: true });
  };

  private onVisibility = () => {
    if (document.hidden) this.suspend();
  };

  applyCommand(command: Command): void {
    if (this.disposed || this.failed) return;
    if (command.kind === "estop") {
      this.telemetry = { ...this.telemetry, mode: command.engage ? "estop" : "idle" };
    }
    if (
      command.kind === "simulation_pause" &&
      command.paused &&
      this.telemetry.simulation?.state === "running"
    )
      this.updateStatus("paused");
    this.post({ type: "command", command });
  }

  readTelemetry(): Telemetry {
    return this.telemetry;
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timeout);
    this.worker?.terminate();
    this.worker = null;
    this.rejectReady?.(new Error("Simulation loading cancelled."));
    this.rejectReady = null;
    window.removeEventListener("blur", this.suspend);
    document.removeEventListener("visibilitychange", this.onVisibility);
  }
}
