# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0

# One-time setup: install Node dependencies.
# Usage:  .\scripts\setup.ps1
param(
    [switch]$IfNeeded
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
    throw "Node.js is not installed. Get it from https://nodejs.org (LTS) and re-run."
}

# npm updates this file after a successful install. A package or lockfile
# change must also refresh an existing node_modules directory.
$installedLock = Join-Path $root "node_modules/.package-lock.json"
if ($IfNeeded -and (Test-Path -LiteralPath $installedLock -PathType Leaf)) {
    $installedAt = (Get-Item -LiteralPath $installedLock).LastWriteTimeUtc
    $needsInstall = $false
    foreach ($name in @("package.json", "package-lock.json")) {
        $inputPath = Join-Path $root $name
        if ((Test-Path -LiteralPath $inputPath) -and
            (Get-Item -LiteralPath $inputPath).LastWriteTimeUtc -gt $installedAt) {
            $needsInstall = $true
        }
    }
    if (-not $needsInstall) { return }
}
Write-Host "Installing dependencies..." -ForegroundColor Cyan
Push-Location -LiteralPath $root
try {
    if (Test-Path -LiteralPath (Join-Path $root "package-lock.json")) {
        npm ci
    } else {
        npm install
    }
    if ($LASTEXITCODE -ne 0) {
        throw "Dependency installation failed (exit code $LASTEXITCODE)."
    }
} finally {
    Pop-Location
}

Write-Host "Setup complete." -ForegroundColor Green
Write-Host ""
Write-Host "Next:" -ForegroundColor Yellow
Write-Host "  .\scripts\start-frontend.ps1   # or  .\scripts\start-all.ps1"
Write-Host "  Browser:  http://localhost:5173"
