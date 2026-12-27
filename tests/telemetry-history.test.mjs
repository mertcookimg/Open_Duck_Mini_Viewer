// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { initialSample, sampleTelemetry, TICK_HZ } from "../src/hooks/telemetryHistory.ts";

const frame = (t, physics = false) => ({
  t,
  simulation: physics ? { state: "running" } : undefined,
  joints: [{ name: "head_yaw", angle_deg: 10 * t }],
});

test("pause updates status without appending a point or mutating a previous sample", () => {
  const first = sampleTelemetry(initialSample, frame(1, true));
  const paused = sampleTelemetry(first, { ...frame(1, true), simulation: { state: "paused" } });
  assert.equal(paused.tele.simulation.state, "paused");
  assert.equal(paused.jointHistory, first.jointHistory);
  assert.equal(sampleTelemetry(paused, paused.tele), paused);
  const next = sampleTelemetry(paused, frame(2, true));
  assert.equal(first.jointHistory.head_yaw.length, 1);
  assert.deepEqual(next.jointHistory.head_yaw, [
    { t: 1, angleDeg: 10 },
    { t: 2, angleDeg: 20 },
  ]);
});

test("reset and a switch in either direction start new traces, even at the same timestamp", () => {
  let sample = initialSample;
  for (const next of [frame(5), frame(5, true), frame(0, true), frame(6)]) {
    sample = sampleTelemetry(sample, next);
    assert.deepEqual(sample.jointHistory.head_yaw, [{ t: next.t, angleDeg: 10 * next.t }]);
  }
});

test("history retains six seconds of samples and a short trace for temporarily missing joints", () => {
  let sample = initialSample;
  for (let i = 0; i < TICK_HZ * 7; i++) sample = sampleTelemetry(sample, frame(i));
  assert.equal(sample.jointHistory.head_yaw.length, TICK_HZ * 6);
  assert.equal(sample.jointHistory.head_yaw[0].t, TICK_HZ);
  const absent = sampleTelemetry(sample, { ...frame(TICK_HZ * 7), joints: [] });
  assert.equal(absent.jointHistory.head_yaw.length, TICK_HZ);
  assert.deepEqual(sampleTelemetry(absent, { ...frame(0), joints: [] }).jointHistory, {});
});
