// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import assert from "node:assert/strict";
import test from "node:test";
import { PANEL_PRESETS, allPanels, visibleSidePanels, parsePanels } from "../src/layout/panels.ts";
import {
  DEFAULT_COLUMNS,
  DEFAULT_ROWS,
  panelLayout,
  parseColumns,
  parseRows,
} from "../src/layout/panelSizes.ts";
import { parseOverrides, parsePaintDraft } from "../src/paint.ts";

const options = {
  width: 1280,
  height: 800,
  columns: DEFAULT_COLUMNS,
  rows: DEFAULT_ROWS,
  left: true,
  right: true,
  viewer: true,
  painting: false,
  operator: false,
};

test("saved settings accept known booleans, valid colors and bounded sizes only", () => {
  const panels = parsePanels({ retired: true, battery: true, viewer: "false", help: false });
  assert.deepEqual(panels, { ...PANEL_PRESETS.Default, battery: true, help: false });
  assert.deepEqual(visibleSidePanels(panels, "left"), ["battery"]);
  assert.deepEqual(visibleSidePanels(PANEL_PRESETS.Default, "left"), []);
  assert.deepEqual(visibleSidePanels(PANEL_PRESETS.Control, "right"), ["operator"]);
  assert.deepEqual(PANEL_PRESETS.Control, { ...allPanels(false), viewer: true, operator: true });
  assert.equal(parsePanels(null), null);
  assert.equal(parseColumns({ left: 300, right: Infinity }), null);
  assert.equal(parseRows({ top: 123 }), null);
  assert.deepEqual(parseColumns({ left: -3, right: 1200 }), { left: 240, right: 800 });
  assert.deepEqual(parseRows({ top: 95, bottom: 260 }), { top: 100, bottom: 260 });
  assert.equal(parseOverrides(["#af0000"]), null);
  assert.deepEqual(parseOverrides({ head: "#A0b91f", body: "green", foot: 32 }), {
    head: "#A0b91f",
  });
});

test("only visible sides reserve space, including gaps at the stacking threshold", () => {
  assert.equal(panelLayout({ ...options, width: 783 }).stacked, true);
  const minimum = panelLayout({ ...options, width: 784 });
  assert.equal(minimum.stacked, false);
  assert.equal(minimum.before, 240);
  assert.equal(minimum.after, 240);
  const one = panelLayout({ ...options, width: 640, left: false });
  assert.equal(one.stacked, false);
  assert.equal(one.before, 0);
  assert.equal(one.after, 280);
  assert.equal(panelLayout({ ...options, width: 640, viewer: false }).stacked, false);
  assert.equal(panelLayout({ ...options, width: 639, viewer: false }).stacked, true);
});

test("temporary constraints share extra space proportionally and preserve saved settings", () => {
  const columns = Object.freeze({ left: 400, right: 320 });
  const constrained = panelLayout({ ...options, columns, width: 904 });
  assert.equal(constrained.before, 320);
  assert.equal(constrained.after, 280);
  const restored = panelLayout({ ...options, columns });
  assert.equal(restored.before, columns.left);
  assert.equal(restored.after, columns.right);
  const narrow = { ...options, width: 360, height: 654 };
  assert.equal(panelLayout(narrow).before, 170);
  assert.equal(panelLayout({ ...narrow, painting: true }).after, 135);
  const small = panelLayout({ ...narrow, height: 380, painting: true });
  assert.equal(small.before, 100);
  assert.equal(small.after, 100);
  assert.equal(small.viewerMinHeight, 320);
  const compact = { ...narrow, height: 380, operator: true };
  assert.equal(panelLayout(compact).after, DEFAULT_ROWS.bottom);
  assert.equal(panelLayout({ ...compact, rows: { top: 100, bottom: 135 } }).after, 135);
});

test("edits start at the displayed size without changing the opposite pane's preference", () => {
  const desktop = { ...options, width: 1000, columns: { left: 500, right: 500 } };
  const initial = panelLayout(desktop);
  assert.equal(initial.before, 348);
  assert.equal(initial.after, 348);
  const edited = { ...desktop, columns: { left: initial.before - 10, right: 500 } };
  const anchor = { stacked: initial.stacked, available: initial.available, after: initial.after };
  const constrained = panelLayout(edited, anchor);
  assert.equal(constrained.before, 338);
  assert.equal(constrained.after, 348);
  assert.equal(constrained.maxBefore, 348);
  const wide = panelLayout({ ...edited, width: 1440 }, anchor);
  assert.equal(wide.before, 338);
  assert.equal(wide.after, 500);
  assert.equal(panelLayout({ ...edited, left: false }, anchor).after, 500);
});

test("stacked controls can shrink a step without saving the constrained telemetry height", () => {
  const phone = {
    ...options,
    width: 390,
    height: 824,
    operator: true,
    rows: { top: 380, bottom: 500 },
  };
  const initial = panelLayout(phone);
  assert.equal(initial.before, 195);
  assert.equal(initial.after, 315);
  const edited = { ...phone, rows: { top: 380, bottom: initial.after - 10 } };
  const anchor = { stacked: initial.stacked, available: initial.available, before: initial.before };
  const constrained = panelLayout(edited, anchor);
  assert.equal(constrained.before, 195);
  assert.equal(constrained.after, 305);
  const tall = panelLayout({ ...edited, height: 1200 }, anchor);
  assert.equal(tall.before, 380);
  assert.equal(tall.after, 305);
});

test("short landscape can fit one side alongside the 3D viewer but still respects the width budget", () => {
  const phone = { ...options, width: 568, height: 230, left: false };
  assert.equal(panelLayout(phone).stacked, false);
  assert.equal(panelLayout({ ...phone, left: true }).stacked, true);
  assert.equal(panelLayout({ ...phone, width: 480 }).stacked, true);
});

test("stacked telemetry gives the sticks room before requesting outer scrolling", () => {
  const { before, after } = panelLayout({ ...options, width: 390, height: 654, operator: true });
  assert.equal(before, 120);
  assert.equal(after, 220);
  assert.equal(before + after + 64 + 250, 654);
});

test("untouched and invalid paint drafts have no effect, edited colors normalize on commit", () => {
  for (const value of [null, "", "123", "1234567", "##ffaaee", "red"])
    assert.equal(parsePaintDraft(value), null);
  assert.equal(parsePaintDraft(" #aaBB00 "), "#aabb00");
  assert.equal(parsePaintDraft("ABCDEF"), "#abcdef");
});

test("resize limits follow available space, with a usable stick area in short stacks", () => {
  const compact = panelLayout({
    ...options,
    width: 640,
    left: false,
    columns: { left: 280, right: 750 },
  });
  assert.equal(compact.after, 356);
  assert.equal(compact.maxAfter, 356);
  const small = panelLayout({ ...options, width: 320, height: 360, operator: true });
  assert.equal(small.maxAfter, 220);
  assert.equal(small.maxBefore, 100);
});

test("both sidebars follow registry order and leave the center slot to the viewer", () => {
  const all = allPanels(true);
  assert.deepEqual(visibleSidePanels(all, "left"), ["battery", "imu", "jointTrends", "jointTable"]);
  assert.deepEqual(visibleSidePanels(all, "right"), ["operator", "poseEditor", "color", "help"]);
});
