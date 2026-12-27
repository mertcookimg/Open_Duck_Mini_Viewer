// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import type { Command } from "../types";
import { enqueueCommand } from "./commandQueue.ts";
import { applyCommand, type CommandTarget, type RunState } from "./runState.ts";

interface ControlEngine extends CommandTarget {
  readonly data: { readonly time: number };
  readonly config: { timestep: number; decimation: number };
  step(): Promise<void>;
}

interface Clock {
  now(): number;
  schedule(tick: () => Promise<void>, delayMs: number): () => void;
}

const wallClock: Clock = {
  now: () => performance.now(),
  schedule(tick, delayMs) {
    const id = setTimeout(tick, delayMs);
    return () => clearTimeout(id);
  },
};

interface Events {
  publish(state: RunState, realTimeFactor: number): void;
  fail(error: unknown): void;
}

const FRAME_INTERVAL_MS = 1000 / 30;

/** One clock owns inference, the command queue and all pending wakeups.
 * Loading commands are consumed before the first snapshot. */
export function startControlLoop(
  engine: ControlEngine,
  pending: readonly Command[],
  events: Events,
  clock = wallClock,
) {
  const periodMs = engine.config.timestep * engine.config.decimation * 1000;
  const commands = [...pending];
  let state: RunState = "running";
  let stepping = false;
  let failed = false;
  let cancelTick: (() => void) | undefined;
  let wallStart = 0;
  let simStart = 0;
  let nextStepAt = 0;
  let lastPublished = 0;

  function restartClock() {
    wallStart = clock.now();
    simStart = engine.data.time;
    nextStepAt = wallStart;
  }

  function publish() {
    const now = clock.now();
    const elapsed = (now - wallStart) / 1000;
    const factor = state === "running" && elapsed > 0 ? (engine.data.time - simStart) / elapsed : 0;
    events.publish(state, factor);
    lastPublished = now;
  }

  // An explicit control change should be visible immediately, even when paused.
  function drainCommands(): boolean {
    let changed = false;
    for (const command of commands) {
      const previous = state;
      state = applyCommand(engine, state, command);
      if (command.kind === "simulation_reset" || (previous !== "running" && state === "running")) {
        restartClock();
      }
      // Continuous inputs only affect the next step. Publishing on every
      // pointer move would resend the same joint data even while paused.
      if (command.kind !== "velocity" && command.kind !== "look") changed = true;
    }
    commands.length = 0;
    return changed;
  }

  async function tick() {
    if (stepping || failed) return;
    stepping = true;
    cancelTick?.();
    cancelTick = undefined;
    try {
      if (drainCommands()) publish();
      if (state !== "running") return;
      const now = clock.now();
      // Input can wake the loop but only the deadline authorizes a step.
      if (now >= nextStepAt) {
        nextStepAt = now + periodMs;
        await engine.step();
        // Commands received during inference share the next control boundary.
        if (drainCommands() || clock.now() - lastPublished >= FRAME_INTERVAL_MS) publish();
      }
      if (state === "running") {
        cancelTick = clock.schedule(tick, Math.max(0, nextStepAt - clock.now()));
      }
    } catch (error) {
      failed = true;
      events.fail(error);
    } finally {
      stepping = false;
    }
  }

  restartClock();
  drainCommands();
  publish();
  if (state === "running") cancelTick = clock.schedule(tick, 0);

  return {
    enqueue(command: Command) {
      if (failed) return;
      enqueueCommand(commands, command);
      void tick();
    },
  };
}
