$ErrorActionPreference = 'Stop'

Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    $node = git config --get home.nodePath
    if ($LASTEXITCODE -eq 1) {
        $node = (Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    } elseif ($LASTEXITCODE -ne 0) {
        throw 'Could not read home.nodePath from Git.'
    }

    if (-not $node -or -not (Test-Path -LiteralPath $node -PathType Leaf)) {
        throw 'Install Node.js 24 with npm or set git config --local home.nodePath to its executable.'
    }
    $version = & $node --version
    if ($LASTEXITCODE -ne 0 -or $version -notmatch '^v24\.') {
        throw "Home needs Node.js 24. Check home.nodePath and PATH. Found $version."
    }

    $env:PATH = "$(Split-Path -Parent $node)$([IO.Path]::PathSeparator)$env:PATH"
    $npmName = if ($env:OS -eq 'Windows_NT') { 'npm.cmd' } else { 'npm' }
    $npm = Get-Command $npmName -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $npm) {
        throw "Install npm alongside Node.js 24. Node executable is $node."
    }
    Write-Host "Using Node.js $version from $node."
    & $npm.Source ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) {
        throw 'npm ci failed. Check the registry or cache error above and rerun setup.'
    }

    if (-not $env:HOME_TEST_CHROME_PATH -and $env:ProgramFiles) {
        $chrome = Join-Path $env:ProgramFiles 'Google/Chrome/Application/chrome.exe'
        if (Test-Path -LiteralPath $chrome -PathType Leaf) {
            $env:HOME_TEST_CHROME_PATH = $chrome
        }
    }
    & $node --input-type=module -e 'import { chromium } from "@playwright/test"; const browser = await chromium.launch({ executablePath: process.env.HOME_TEST_CHROME_PATH }); await browser.close();'
    if ($LASTEXITCODE -ne 0) {
        throw 'Browser check failed. Set HOME_TEST_CHROME_PATH to a working Chrome executable or clear it and run npx playwright install chromium.'
    }
    Write-Host 'Home worktree is ready. Run npm test or npm run test:e2e in this PowerShell session.'
} finally {
    Pop-Location
}
