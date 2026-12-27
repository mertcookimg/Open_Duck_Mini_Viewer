// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { startControlLoop } from "../src/simulation/controlLoop.ts";

const pause = { kind: "simulation_pause", paused: true };
const resume = { kind: "simulation_pause", paused: false };

function fixture(step = async () => {}, pending = []) {
  let now = 0;
  let scheduled;
  let count = 0;
  const snapshots = [];
  const errors = [];
  const looks = [];
  const engine = {
    data: { time: 0 },
    config: { timestep: 0.002, decimation: 10 },
    setVelocity() {},
    setLook(target) {
      looks.push(target);
    },
    reset() {
      this.data.time = 0;
    },
    async step() {
      count++;
      await step();
      this.data.time += 0.02;
    },
  };
  const loop = startControlLoop(
    engine,
    pending,
    {
      publish: (state, factor) => snapshots.push({ state, factor, time: engine.data.time }),
      fail: (error) => errors.push(error),
    },
    {
      now: () => now,
      schedule(tick, delay) {
        assert.equal(scheduled, undefined, "only one outstanding wakeup");
        scheduled = { tick, at: now + delay };
        return () => {
          scheduled = undefined;
        };
      },
    },
  );
  return {
    loop,
    snapshots,
    looks,
    errors,
    count: () => count,
    next: () => scheduled?.at,
    elapse(ms) {
      now += ms;
    },
    fire() {
      assert.ok(scheduled);
      now = scheduled.at;
      const { tick } = scheduled;
      scheduled = undefined;
      return tick();
    },
  };
}

test("commands between ticks do not advance time or postpone the next deadline", async () => {
  const f = fixture();
  await f.fire();
  for (let i = 0; i < 19; i++) {
    f.elapse(1);
    f.loop.enqueue({ kind: "velocity", vx: 0.5, vy: 0, wz: 0 });
    f.loop.enqueue(resume);
  }
  assert.equal(f.count(), 1);
  assert.equal(f.next(), 20);
  await f.fire();
  assert.equal(f.count(), 2);
  f.loop.enqueue(pause);
  assert.equal(f.next(), undefined);
  assert.deepEqual(f.snapshots.at(-1), { state: "paused", factor: 0, time: 0.04 });
  assert.deepEqual(f.errors, []);
});

test("gaze input changes the next target without sending unchanged physics snapshots", async () => {
  const f = fixture();
  await f.fire();
  const move = (yaw) => f.loop.enqueue({ kind: "look", target: { yaw_deg: yaw, pitch_deg: 5 } });
  for (let i = 0; i < 10; i++) move(i);
  assert.equal(f.looks.at(-1).yaw_deg, 9);
  assert.equal(f.snapshots.length, 1);
  assert.equal(f.next(), 20);
  await f.fire();
  await f.fire();
  assert.equal(f.snapshots.length, 2);
  f.loop.enqueue(pause);
  assert.equal(f.snapshots.at(-1).state, "paused");
  move(25);
  f.loop.enqueue({ kind: "look", target: null });
  assert.equal(f.looks.at(-1), null);
  assert.equal(f.snapshots.length, 3);
  assert.equal(f.next(), undefined);
  assert.deepEqual(f.errors, []);
});

test("an E-stop received while loading prevents even the first step", () => {
  const f = fixture(undefined, [{ kind: "estop", engage: true }]);
  f.loop.enqueue(resume);
  assert.equal(f.snapshots[0].state, "estop");
  assert.equal(f.next(), undefined);
  assert.equal(f.count(), 0);
});

test("pause during inference is applied before any further step is scheduled", async () => {
  const pending = Promise.withResolvers();
  const f = fixture(() => pending.promise);
  const step = f.fire();
  f.loop.enqueue(pause);
  assert.equal(f.snapshots.length, 1);
  pending.resolve();
  await step;
  assert.equal(f.snapshots.at(-1).state, "paused");
  assert.equal(f.count(), 1);
  assert.equal(f.next(), undefined);
  assert.deepEqual(f.errors, []);
});

test("a failed inference ends the loop even if later commands arrive", async () => {
  const error = new Error("inference");
  const f = fixture(async () => {
    throw error;
  });
  await f.fire();
  f.loop.enqueue(resume);
  assert.deepEqual(f.errors, [error]);
  assert.equal(f.next(), undefined);
  assert.equal(f.count(), 1);
});

test("a reset while paused restarts timing from the reset pose", async () => {
  const f = fixture();
  await f.fire();
  f.loop.enqueue(pause);
  f.elapse(5000);
  f.loop.enqueue({ kind: "simulation_reset" });
  assert.deepEqual(f.snapshots.at(-1), { state: "running", time: 0, factor: 0 });
  assert.equal(f.count(), 2);
  assert.deepEqual(f.errors, []);
});
