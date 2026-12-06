// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { PaintTapTracker } from "../src/components/viewer/paintGesture.ts";

const pointer = (id = 1, x = 100, y = 100, primary = true, button = 0) => ({
  pointerId: id,
  clientX: x,
  clientY: y,
  isPrimary: primary,
  button,
});

test("a single primary pointer paints, but other buttons and inactive paint mode do not", () => {
  for (const [start, enabled, expected] of [
    [pointer(), true, true],
    [pointer(), false, false],
    [pointer(1, 100, 100, false), true, false],
    [pointer(1, 100, 100, true, 2), true, false],
  ]) {
    const gesture = new PaintTapTracker();
    gesture.begin(start, enabled, 0);
    assert.equal(gesture.finish(start, 100), expected);
  }
});

test("two-finger camera gestures never paint in either release order", () => {
  for (const order of [
    [1, 2],
    [2, 1],
  ]) {
    const gesture = new PaintTapTracker();
    gesture.begin(pointer(1), true, 0);
    gesture.begin(pointer(2, 200, 100, false), true, 50);
    gesture.move(pointer(1, 88));
    for (const id of order)
      assert.equal(gesture.finish(pointer(id, id === 1 ? 88 : 200), 100), false);
    // Once all fingers are lifted, the next ordinary tap works again.
    gesture.begin(pointer(3), true, 150);
    assert.equal(gesture.finish(pointer(3), 200), true);
  }
});

test("dragging away and back, long holds and mismatched releases do not paint", () => {
  const gesture = new PaintTapTracker();
  gesture.begin(pointer(), true, 0);
  gesture.move(pointer(1, 115));
  gesture.move(pointer());
  assert.equal(gesture.finish(pointer(), 100), false);
  gesture.begin(pointer(), true, 200);
  assert.equal(gesture.finish(pointer(), 801), false);
  gesture.begin(pointer(), true, 900);
  assert.equal(gesture.finish(pointer(2), 950), false);
  assert.equal(gesture.finish(pointer(), 1_000), false);
});

test("cancellation or lost capture rejects the old tap without stranding the next one", () => {
  const gesture = new PaintTapTracker();
  gesture.begin(pointer(), true, 0);
  gesture.cancel(1);
  assert.equal(gesture.finish(pointer(), 100), false);
  gesture.begin(pointer(2), true, 150);
  assert.equal(gesture.finish(pointer(2), 200), true);
});
