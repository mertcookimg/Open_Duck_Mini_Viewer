// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "@playwright/test";
import { previewServer } from "./playwright.preview";

/** Smoke-check other browser engines against the production Pages build. */
export default defineConfig({
  testDir: "./tests/compat",
  outputDir: "./test-results/compatibility",
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 1,
  use: {
    baseURL: previewServer.url,
    viewport: { width: 1280, height: 900 },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "firefox", use: { browserName: "firefox" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: previewServer,
});
