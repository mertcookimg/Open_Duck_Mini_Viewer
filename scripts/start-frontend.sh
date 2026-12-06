#!/usr/bin/env bash
# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0

# Start the Open_Duck_Mini_Viewer dev server (Vite).
# Usage:  ./scripts/start-frontend.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

"$root/scripts/setup.sh" --if-needed
exec npm run dev -- --port 5173 --strictPort
