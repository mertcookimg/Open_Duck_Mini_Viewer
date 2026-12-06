# Copyright 2026 Masato Kobayashi
# SPDX-License-Identifier: Apache-2.0

# Start the Open_Duck_Mini_Viewer.
# Usage:
#   .\scripts\start-all.ps1
#   .\scripts\start-all.ps1 -NoBrowser
param(
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
& (Join-Path $PSScriptRoot "setup.ps1") -IfNeeded

# Keep Vite in the current console so Ctrl+C stops it, matching start-all.sh.
# Only the browser-ready check runs in the background; no shell command is
# assembled from the checkout path (which may contain spaces or apostrophes).
$browserJob = $null
try {
    if (-not $NoBrowser) {
        $browserJob = Start-Job -ScriptBlock {
            $deadline = (Get-Date).AddSeconds(30)
            do {
                Start-Sleep -Milliseconds 400
                try {
                    $response = Invoke-WebRequest -Uri "http://localhost:5173" -UseBasicParsing -TimeoutSec 1 -ErrorAction Stop
                    if ($response.StatusCode -eq 200) {
                        Start-Process "http://localhost:5173"
                        return
                    }
                } catch { }
            } while ((Get-Date) -lt $deadline)
            Write-Warning "Vite did not respond at http://localhost:5173 within 30 seconds."
        }
    }
    Write-Host "Running. Ctrl+C to stop." -ForegroundColor Green
    & (Join-Path $PSScriptRoot "start-frontend.ps1")
} finally {
    if ($null -ne $browserJob) {
        Stop-Job -Job $browserJob
        Receive-Job -Job $browserJob
        Remove-Job -Job $browserJob
    }
}
