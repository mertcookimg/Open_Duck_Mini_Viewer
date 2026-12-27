// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "@playwright/test";
import { previewServer } from "./playwright.preview";
import config from "./playwright.config";

// A plain static server with the same project subpath as GitHub Pages.
export default defineConfig({
  ...config,
  testIgnore: "**/parity.spec.ts",
  use: { ...config.use, baseURL: previewServer.url },
  webServer: previewServer,
});
