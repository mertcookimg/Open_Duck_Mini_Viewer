// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

// A plain static server with the same project subpath as GitHub Pages.
export default defineConfig({
  ...config,
  testIgnore: "**/parity.spec.ts",
  use: { ...config.use, baseURL: "http://127.0.0.1:4173/Open_Duck_Mini_Viewer/" },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --port 4173 --base /Open_Duck_Mini_Viewer/",
    url: "http://127.0.0.1:4173/Open_Duck_Mini_Viewer/",
    reuseExistingServer: !process.env.CI,
  },
});
