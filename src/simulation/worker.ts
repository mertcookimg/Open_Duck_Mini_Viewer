// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command } from "../types";
import { WalkingEngine } from "./engine";
import { enqueueCommand } from "./commandQueue";
import type { WorkerRequest, WorkerResponse } from "./protocol";

const send = (message: WorkerResponse) => postMessage(message);
let engine: WalkingEngine | null = null;
let running = false;
let estop = false;
let pumping = false;
let initializing = false;
let failed = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let commands: Command[] = [];
let wallStart = 0;
let simStart = 0;
let lastPublished = 0;
let nextStepAt = 0;

function publish() {
  if (!engine) return;
  const elapsed = (performance.now() - wallStart) / 1000;
  const factor = running && elapsed > 0 ? (engine.data.time - simStart) / elapsed : 0;
  send({
    type: "snapshot",
    telemetry: engine.snapshot(running ? "running" : "paused", factor, estop),
  });
  lastPublished = performance.now();
}

function applyCommands() {
  if (!engine) return;
  const restartClock = () => {
    wallStart = performance.now();
    simStart = engine!.data.time;
    nextStepAt = wallStart;
  };
  for (const command of commands) {
    if (command.kind === "simulation_reset") {
      engine.reset();
      running = !estop;
      restartClock();
    } else if (command.kind === "simulation_pause") {
      const resume = !command.paused && !estop;
      if (resume === running) continue;
      if (resume && !running) restartClock();
      running = resume;
      engine.setVelocity(0, 0, 0);
    } else if (command.kind === "estop") {
      estop = command.engage;
      running = false;
      engine.setVelocity(0, 0, 0);
    } else if (command.kind === "motion" && !estop) {
      if (engine.startMotion(command.name)) {
        if (!running) restartClock();
        running = true;
      }
    } else if (command.kind === "pose_override" && !estop) {
      engine.setPoseOverrides(command.overrides);
      if (command.overrides !== null) {
        if (!running) restartClock();
        running = true;
      }
    } else if (command.kind === "look" && (!estop || command.target === null)) {
      engine.setLook(command.target);
    } else if (command.kind === "reset_odom") {
      engine.resetOdom();
    } else if (command.kind === "velocity" && running && !estop) {
      engine.setVelocity(command.vx, command.vy, command.wz);
    }
  }
  commands = [];
}

async function pump() {
  if (pumping || !engine || failed) return;
  pumping = true;
  clearTimeout(timer);
  try {
    const changed = commands.some((command) => command.kind !== "velocity");
    applyCommands();
    if (changed) publish();
    if (!running) return;
    // Input messages may wake the worker between control ticks. They must not
    // accelerate the physics clock or run an extra inference ahead of time.
    const remaining = nextStepAt - performance.now();
    if (remaining > 0) {
      timer = setTimeout(() => void pump(), remaining);
      return;
    }
    const start = performance.now();
    await engine.step();
    // Commands received during asynchronous inference apply at a control boundary.
    if (commands.length) {
      const statusChanged = commands.some((command) => command.kind !== "velocity");
      applyCommands();
      if (statusChanged || performance.now() - lastPublished >= 1000 / 30) publish();
    } else if (performance.now() - lastPublished >= 1000 / 30) publish();
    if (running) {
      const controlMs = engine.config.timestep * engine.config.decimation * 1000;
      nextStepAt = start + controlMs;
      timer = setTimeout(() => void pump(), Math.max(0, controlMs - (performance.now() - start)));
    }
  } catch (error) {
    running = false;
    failed = true;
    send({ type: "error", message: error instanceof Error ? error.message : String(error) });
  } finally {
    pumping = false;
  }
}

onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === "initialize") {
    if (initializing || engine) return;
    initializing = true;
    try {
      engine = await WalkingEngine.load(data.assetRoot, (message) =>
        send({ type: "progress", message }),
      );
      running = !estop;
      wallStart = performance.now();
      simStart = engine.data.time;
      nextStepAt = wallStart;
      applyCommands();
      publish();
      send({ type: "ready" });
      if (running) void pump();
    } catch (error) {
      failed = true;
      send({ type: "error", message: error instanceof Error ? error.message : String(error) });
    }
  } else {
    // Inference is serialized; preserve control transitions that arrive while
    // it is in flight, while collapsing uninterrupted pointer/slider bursts.
    enqueueCommand(commands, data.command);
    await pump();
  }
};
