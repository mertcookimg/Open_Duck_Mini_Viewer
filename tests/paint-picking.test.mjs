// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { pickPaintHit } from "../src/components/viewer/paintPicking.ts";

const atRadius = (dx, dy, radius) => Math.abs(Math.hypot(dx, dy) - radius) < 1e-9;

test("a direct hit wins without sampling neighboring parts", () => {
  const center = { link: "head", distance: 10 };
  const samples = [];
  const hit = pickPaintHit((dx, dy) => {
    samples.push([dx, dy]);
    return dx === 0 && dy === 0 ? center : { link: "body", distance: 1 };
  });
  assert.equal(hit, center);
  assert.deepEqual(samples, [[0, 0]]);
});

test("a nearby screen hit wins over a nearer-camera part farther from the pointer", () => {
  const nearPointer = { link: "leg", distance: 10 };
  const samples = [];
  const hit = pickPaintHit((dx, dy) => {
    samples.push(Math.hypot(dx, dy));
    if (dx === -4 && dy === 0) return nearPointer;
    if (atRadius(dx, dy, 8)) return { link: "body", distance: 1 };
    return null;
  });
  assert.equal(hit, nearPointer);
  assert.equal(samples.length, 9);
  assert.ok(samples.every((radius) => radius <= 4 + 1e-9));
});

test("depth resolves a shared radius and exact depth ties retain the first hit", () => {
  const farther = { link: "left", distance: 8 };
  const nearer = { link: "right", distance: 2 };
  const tied = { link: "upper", distance: 2 };
  const hit = pickPaintHit((dx, dy) => {
    if (dx === -4 && dy === 0) return farther;
    if (dx === 4 && dy === 0) return nearer;
    if (dx === 0 && dy === -4) return tied;
    return null;
  });
  assert.equal(hit, nearer);
});

test("diagonal hits have the same radius as cardinal hits", () => {
  const diagonal = { link: "antenna", distance: 2 };
  const hit = pickPaintHit((dx, dy) => {
    if (dx === -4 && dy === 0) return { link: "head", distance: 5 };
    if (dx > 0 && dy > 0 && atRadius(dx, dy, 4)) return diagonal;
    return null;
  });
  assert.equal(hit, diagonal);
});

test("touch reaches small parts beyond the mouse radius without exceeding its bound", () => {
  const outer = { link: "foot", distance: 4 };
  const sample = (dx, dy) => (atRadius(dx, dy, 20) ? outer : null);
  assert.equal(pickPaintHit(sample), null);
  assert.equal(pickPaintHit(sample, "touch"), outer);
  assert.equal(
    pickPaintHit((dx, dy) => (Math.hypot(dx, dy) > 20.0001 ? outer : null), "touch"),
    null,
  );
});

test("misses use at most 25 mouse/pen or 41 touch samples with fixed CSS-pixel rings", () => {
  for (const [pointerType, count, radii] of [
    [undefined, 25, [0, 4, 8, 12]],
    ["mouse", 25, [0, 4, 8, 12]],
    ["pen", 25, [0, 4, 8, 12]],
    ["unknown", 25, [0, 4, 8, 12]],
    ["touch", 41, [0, 4, 8, 12, 16, 20]],
  ]) {
    const samples = [];
    assert.equal(
      pickPaintHit((dx, dy) => {
        samples.push([dx, dy]);
        return null;
      }, pointerType),
      null,
    );
    assert.equal(samples.length, count);
    assert.equal(new Set(samples.map(([dx, dy]) => `${dx},${dy}`)).size, count);
    assert.deepEqual(
      [...new Set(samples.map(([dx, dy]) => Math.round(Math.hypot(dx, dy))))],
      radii,
    );
    for (const [dx, dy] of samples) {
      const distance = Math.hypot(dx, dy);
      assert.ok(radii.some((radius) => Math.abs(distance - radius) < 1e-9));
    }
  }
});
