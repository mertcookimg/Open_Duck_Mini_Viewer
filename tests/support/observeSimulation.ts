// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Page } from "@playwright/test";
import type { Command } from "../../src/types";
import type {
  SimulationTelemetry,
  WorkerRequest,
  WorkerResponse,
} from "../../src/simulation/protocol";

interface Observations {
  worker: Worker | null;
  activeWorkers: number;
  createdWorkers: number;
  snapshot: SimulationTelemetry | null;
  snapshots: SimulationTelemetry[];
  commands: Command[];
}

declare global {
  interface Window {
    __simulation: Observations;
  }
}

/** Install before navigation. Only tests that inspect transitions need a history.
 * Preserve the native worker so the same observer exercises dev and production. */
export async function observeSimulation(
  page: Page,
  record: { commands?: boolean; snapshots?: boolean } = {},
) {
  await page.addInitScript((record) => {
    const observed: Observations = {
      worker: null,
      activeWorkers: 0,
      createdWorkers: 0,
      snapshot: null,
      snapshots: [],
      commands: [],
    };
    window.__simulation = observed;
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      private live = true;

      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        observed.createdWorkers++;
        observed.activeWorkers++;
        observed.worker = this;
        observed.snapshot = null;
        this.addEventListener("message", ({ data }: MessageEvent<WorkerResponse>) => {
          if (observed.worker !== this || data?.type !== "snapshot") return;
          observed.snapshot = data.telemetry;
          if (record.snapshots) observed.snapshots.push(data.telemetry);
        });
      }

      postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
        const request = message as WorkerRequest;
        if (record.commands && observed.worker === this && request?.type === "command") {
          observed.commands.push(structuredClone(request.command));
        }
        if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }

      terminate() {
        if (!this.live) return;
        this.live = false;
        observed.activeWorkers--;
        if (observed.worker === this) {
          observed.worker = null;
          observed.snapshot = null;
        }
        super.terminate();
      }
    };
  }, record);
}
