// Copyright 2026 Masato Kobayashi
// SPDX-License-Identifier: Apache-2.0

// Both production suites run sequentially against the same project subpath.
// Keep the readiness check, browser navigation and Vite on the same port.
const port = Number(process.env.PLAYWRIGHT_PREVIEW_PORT ?? 4175);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PLAYWRIGHT_PREVIEW_PORT must be a port number from 1 to 65535.");
}
const base = "/Open_Duck_Mini_Viewer/";
export const previewServer = {
  command: `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort --base ${base}`,
  url: `http://127.0.0.1:${port}${base}`,
  reuseExistingServer: false,
};
