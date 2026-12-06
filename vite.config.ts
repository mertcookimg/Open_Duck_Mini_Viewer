// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Fully client-side deployment. `base: "./"` makes the built bundle work no
// matter what subpath GitHub Pages serves it under (project pages live at
// `/<repo>/`, user pages at `/`). The robot model runs in-process; no proxy
// or backend.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  // Discover the lazy worker dependencies before the first click so Vite's
  // development optimizer does not reload the page during model loading.
  optimizeDeps: { include: ["@mujoco/mujoco", "onnxruntime-web/wasm"] },
  server: {
    port: 5173,
  },
});
