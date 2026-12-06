# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0

# Start the Open_Duck_Mini_Viewer dev server (Vite).
# Usage:  .\scripts\start-frontend.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

& (Join-Path $PSScriptRoot "setup.ps1") -IfNeeded
Push-Location -LiteralPath $root
try {
    # Quote the separator so PowerShell forwards it to npm.ps1.
    npm run dev '--' --port 5173 --strictPort
    if ($LASTEXITCODE -ne 0) {
        throw "The dev server stopped with exit code $LASTEXITCODE."
    }
} finally {
    Pop-Location
}
