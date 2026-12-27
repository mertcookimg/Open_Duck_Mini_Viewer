// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { composeVelocity, isMoving } from "../src/hooks/velocityInputs.ts";

test("turn keys preserve a held MOVE stick on both keydown and keyup", () => {
  const keys = new Set();
  const move = { x: 0.25, y: 0.7 };
  assert.deepEqual(composeVelocity(keys, move, 0), { vx: 0.7, vy: 0.25, wz: 0 });
  keys.add("q");
  assert.deepEqual(composeVelocity(keys, move, 0), { vx: 0.7, vy: 0.25, wz: -1 });
  keys.delete("q");
  assert.deepEqual(composeVelocity(keys, move, 0), { vx: 0.7, vy: 0.25, wz: 0 });
});

test("releasing a stick preserves held keys and the other stick", () => {
  const keys = new Set(["w"]);
  assert.deepEqual(composeVelocity(keys, { x: -0.6, y: 0 }, 0.4), {
    vx: 1,
    vy: -0.6,
    wz: 0.4,
  });
  assert.deepEqual(composeVelocity(keys, { x: 0, y: 0 }, 0.4), {
    vx: 1,
    vy: 0,
    wz: 0.4,
  });
  assert.deepEqual(composeVelocity(keys, { x: -0.6, y: 0 }, 0), {
    vx: 1,
    vy: -0.6,
    wz: 0,
  });
});

test("same-axis inputs saturate, opposite inputs cancel, and releases restore the remaining source", () => {
  const move = { x: 0, y: 0.7 };
  assert.deepEqual(composeVelocity(new Set(["w", "e"]), move, 0.5), {
    vx: 1,
    vy: 0,
    wz: 1,
  });
  assert.deepEqual(composeVelocity(new Set(["s", "q"]), { x: 0, y: 1 }, 1), {
    vx: 0,
    vy: 0,
    wz: 0,
  });
  assert.deepEqual(composeVelocity(new Set(), move, 0.5), { vx: 0.7, vy: 0, wz: 0.5 });
  assert.deepEqual(composeVelocity(new Set(), { x: 0, y: 0 }, 0), { vx: 0, vy: 0, wz: 0 });
});

test("invalid stick values cannot poison valid keyboard input or exceed command bounds", () => {
  assert.deepEqual(composeVelocity(new Set(["w", "a", "q"]), { x: Infinity, y: NaN }, -Infinity), {
    vx: 1,
    vy: -1,
    wz: -1,
  });
  assert.deepEqual(composeVelocity(new Set(), { x: 4, y: -4 }, 3), {
    vx: -1,
    vy: 1,
    wz: 1,
  });
});

test("tiny stick noise and near cancellation are neutral on every axis", () => {
  const still = composeVelocity(new Set(["w"]), { x: 0.001, y: -0.9995 }, -0.0005);
  assert.deepEqual(still, { vx: 0, vy: 0, wz: 0 });
  assert.equal(isMoving({ vx: 0.001, vy: -0.001, wz: NaN }), false);
  assert.equal(isMoving(composeVelocity(new Set(), { x: 0, y: 0.004 }, 0)), true);
});
