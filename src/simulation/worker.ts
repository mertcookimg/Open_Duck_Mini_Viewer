// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command } from "../types";
import { WalkingEngine } from "./engine";
import { startControlLoop } from "./controlLoop";
import { enqueueCommand } from "./commandQueue";
import type { WorkerRequest, WorkerResponse } from "./protocol";

const send = (message: WorkerResponse) => postMessage(message);
const pending: Command[] = [];
let worker:
  | { phase: "new" | "loading" | "failed" }
  | { phase: "ready"; loop: ReturnType<typeof startControlLoop> } = { phase: "new" };

function fail(error: unknown) {
  worker = { phase: "failed" };
  send({ type: "error", message: error instanceof Error ? error.message : String(error) });
}

onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  if (worker.phase === "failed") return;
  if (data.type === "command") {
    if (worker.phase === "ready") worker.loop.enqueue(data.command);
    else enqueueCommand(pending, data.command);
    return;
  }
  if (worker.phase !== "new") return;
  worker = { phase: "loading" };
  try {
    const engine = await WalkingEngine.load(data.assetRoot, (message) =>
      send({ type: "progress", message }),
    );
    const loop = startControlLoop(engine, pending, {
      publish: (state, factor) =>
        send({ type: "snapshot", telemetry: engine.snapshot(state, factor) }),
      fail,
    });
    pending.length = 0;
    worker = { phase: "ready", loop };
    send({ type: "ready" });
  } catch (error) {
    fail(error);
  }
};
