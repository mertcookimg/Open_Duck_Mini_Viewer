#!/usr/bin/env bash
# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0

# One-time setup: install Node dependencies.
# Works on Linux, macOS, WSL, and Git Bash on Windows.
# Usage:  ./scripts/setup.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != "--if-needed" ) ]]; then
  echo "Usage: $0 [--if-needed]" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "WARNING: Node.js is not installed. Get it from https://nodejs.org (LTS) and re-run." >&2
  exit 1
fi
installed_lock="$root/node_modules/.package-lock.json"
if [[ "${1:-}" == "--if-needed" && -f "$installed_lock" &&
      ! "$root/package.json" -nt "$installed_lock" &&
      ! "$root/package-lock.json" -nt "$installed_lock" ]]; then
  exit 0
fi
echo "Installing dependencies..."
(
  cd "$root"
  if [[ -f package-lock.json ]]; then npm ci; else npm install; fi
)

echo
echo "Setup complete."
echo
echo "Next:"
echo "  ./scripts/start-frontend.sh   # or  ./scripts/start-all.sh"
echo "  Browser:  http://localhost:5173"
