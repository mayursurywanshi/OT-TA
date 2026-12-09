#Requires -Version 7.3
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$ApprovedNode,
    [Parameter(Mandatory)][string]$ApprovedElectron,
    [Parameter(Mandatory)][string]$ApprovedEmbeddedNode,
    [Parameter(Mandatory)][string]$ApprovedChromium,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$LockSha256,
    [Parameter(Mandatory)][string]$ElectronZip,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$ElectronZipSha256,
    [Parameter(Mandatory)][string]$NpmCache,
    [Parameter(Mandatory)][string]$BuilderCache,
    [Parameter(Mandatory)][string]$Gitleaks,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$GitleaksSha256,
    [Parameter(Mandatory)][string]$SevenZip,
    [string]$StorageUsbRoot
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (-not $IsWindows -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'Use a disposable Windows x64 guest.'
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if ($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run using the test guest standard-user account.'
}

function Assert-Offline {
    $active = @(Get-NetAdapter -IncludeHidden | Where-Object {
        $_.Status -eq 'Up' -and $_.ifType -ne 24
    })
    $defaults = @(Get-NetRoute -PolicyStore ActiveStore | Where-Object {
        $_.DestinationPrefix -in @('0.0.0.0/0', '::/0')
    })
    if ($active.Count -or $defaults.Count) { throw 'Detach the guest network adapters before verification.' }
}

function Assert-Hash([string]$Path, [string]$Expected) {
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Expected) {
        throw "SHA-256 mismatch for $Path"
    }
}

function Write-Inventory([string]$Path, [string]$Output) {
    $base = (Resolve-Path -LiteralPath $Path).Path
    $rows = Get-ChildItem -LiteralPath $base -Recurse -Force | Sort-Object FullName | ForEach-Object {
        if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Unexpected reparse point in package: $($_.Name)"
        }
        if (-not $_.PSIsContainer) {
            [ordered]@{
                path = [IO.Path]::GetRelativePath($base, $_.FullName).Replace('\', '/')
                bytes = $_.Length
                sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            }
        }
    }
    ConvertTo-Json -InputObject @($rows) -Depth 3 | Set-Content -LiteralPath $Output
}

function Test-PackagedSmoke([string]$Executable, [string]$ResultPath, [string]$EvidencePath) {
    $process = Start-Process -FilePath $Executable -ArgumentList '--otta-smoke' -PassThru
    if (-not $process.WaitForExit(180000)) {
        throw 'Packaged smoke timed out. Shut down the disposable guest before retrying.'
    }
    if ($process.ExitCode -ne 0) { throw "Packaged smoke exit code $($process.ExitCode)" }
    $result = Get-Content -LiteralPath $ResultPath -Raw | ConvertFrom-Json
    $release = $result.business.release
    if ($result.arch -ne 'x64' -or $result.electron -ne $ApprovedElectron -or
        $result.node -ne $ApprovedEmbeddedNode -or $result.chromium -ne $ApprovedChromium -or -not $result.sqlite -or
        -not $result.rendererIsolated -or -not $result.rendererSandboxed -or
        -not $result.onlineDisabled -or -not $result.untrustedSenderRejected -or
        -not $result.cspVerified -or $result.retry -ne 'passed' -or
        $result.health.status -ne 'ok' -or $result.business.operations -ne 20 -or
        -not $result.business.reopened -or -not $result.business.snapshotsPreserved -or
        ($release.boundaryMinutes -join ',') -ne '235,251,245,2288' -or
        ($release.nineRows -join ',') -ne '3812,3828' -or $release.pdfPages -ne 2 -or
        -not $release.documentVerifiedAfterReopen) {
        throw 'Packaged runtime or offline workflow assertions did not pass.'
    }
    Copy-Item -LiteralPath $ResultPath -Destination $EvidencePath
}

Assert-Offline
$ElectronZip = (Resolve-Path -LiteralPath $ElectronZip).Path
$NpmCache = (Resolve-Path -LiteralPath $NpmCache).Path
$BuilderCache = (Resolve-Path -LiteralPath $BuilderCache).Path
$Gitleaks = (Resolve-Path -LiteralPath $Gitleaks).Path
$SevenZip = (Resolve-Path -LiteralPath $SevenZip).Path
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$evidence = Join-Path ([IO.Path]::GetTempPath()) ('otta-release-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $evidence | Out-Null
Write-Host "Verification evidence: $evidence"

Push-Location -LiteralPath $root
$offlineEnvironment = @{
    ELECTRON_BUILDER_CACHE = $BuilderCache
    npm_config_cache = $NpmCache
    npm_config_userconfig = (Join-Path $evidence 'user.npmrc')
    npm_config_globalconfig = (Join-Path $evidence 'global.npmrc')
}
$previousEnvironment = @{}
foreach ($name in $offlineEnvironment.Keys) {
    $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
    [Environment]::SetEnvironmentVariable($name, $offlineEnvironment[$name], 'Process')
}
try {
    foreach ($override in @('NODE_OPTIONS', 'NODE_PATH', 'ELECTRON_RUN_AS_NODE',
            'ELECTRON_NO_SANDBOX', 'ELECTRON_OVERRIDE_DIST_PATH', 'PORTABLE_EXECUTABLE_DIR')) {
        if (Test-Path -LiteralPath "Env:$override") { throw "Unexpected environment override: $override" }
    }
    foreach ($path in @('node_modules', 'dist', 'packaging-output', '.runtime', '.env', '.tools', '.npmrc')) {
        if (Test-Path -LiteralPath $path) { throw "Use a clean release source copy without $path" }
    }
    New-Item -ItemType File -Path $offlineEnvironment.npm_config_userconfig, $offlineEnvironment.npm_config_globalconfig | Out-Null
    Assert-Hash 'package-lock.json' $LockSha256
    Assert-Hash $ElectronZip $ElectronZipSha256
    Assert-Hash $Gitleaks $GitleaksSha256
    if ((Split-Path -Leaf $ElectronZip) -cne "electron-v$ApprovedElectron-win32-x64.zip") {
        throw 'Expected the approved official Windows x64 Electron archive.'
    }
    $manifest = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
    if ($manifest.devDependencies.electron -ne $ApprovedElectron -or
        ((node --version).Trim() -ne "v$ApprovedNode")) { throw 'Runtime versions differ from approval.' }

    npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
    Assert-Hash 'package-lock.json' $LockSha256
    $installed = Get-Content -LiteralPath 'node_modules/electron/package.json' -Raw | ConvertFrom-Json
    if ($installed.version -ne $ApprovedElectron) { throw 'Installed Electron resolution differs from approval.' }
    npm.cmd run typecheck
    npm.cmd run lint
    npm.cmd exec --offline -- eslint scripts/packaging
    npm.cmd run format:check
    npm.cmd test
    npm.cmd run build:desktop
    if ($StorageUsbRoot) {
        node scripts/packaging/verify-storage-recovery.mjs $StorageUsbRoot |
            Tee-Object -FilePath (Join-Path $evidence 'storage-recovery.txt')
    }
    node scripts/packaging/verify.mjs --startup-only | Set-Content (Join-Path $evidence 'startup.json')
    foreach ($directory in @('backend', 'frontend', 'shared', 'dist', 'scripts/packaging')) {
        & $Gitleaks dir $directory --config .gitleaks.toml --redact=100 --no-banner --ignore-gitleaks-allow
    }

    node scripts/packaging/build-windows.mjs dir "--config.electronDist=$ElectronZip"
    node scripts/packaging/build-windows.mjs portable --config.directories.output=packaging-output/portable "--config.electronDist=$ElectronZip"
    $launcher = "packaging-output/portable/OT-TA-$($manifest.version)-win-x64-portable.exe"
    node scripts/packaging/verify.mjs packaging-output/win-unpacked $launcher | Set-Content (Join-Path $evidence 'unpacked-verification.jsonl')
    $extracted = Join-Path $evidence 'launcher-inspection'
    & $SevenZip x $launcher "-o$extracted" 'app-64.7z' -r -y -bso0
    $embedded = @(Get-ChildItem -LiteralPath $extracted -Filter app-64.7z -File -Recurse)
    if ($embedded.Count -ne 1) { throw 'Expected exactly one portable x64 payload.' }
    $payload = Join-Path $evidence 'payload'
    & $SevenZip x $embedded[0].FullName "-o$payload" -y -bso0
    node scripts/packaging/verify.mjs $payload --portable-payload | Set-Content (Join-Path $evidence 'payload-verification.json')
    foreach ($pair in @(@('packaging-output/win-unpacked', 'unpacked-files.json'),
            @('packaging-output/portable', 'portable-files.json'), @($payload, 'payload-files.json'))) {
        Write-Inventory $pair[0] (Join-Path $evidence $pair[1])
    }

    # Distinct synthetic roots exercise path relocation and both distribution forms.
    $unpacked = Join-Path $evidence 'Unpacked OT-TA'
    $portable = Join-Path $evidence 'Portable OT-TA'
    Copy-Item -LiteralPath 'packaging-output/win-unpacked' -Destination $unpacked -Recurse
    New-Item -ItemType Directory -Path $portable | Out-Null
    Copy-Item -LiteralPath $launcher -Destination (Join-Path $portable 'OT-TA.exe')
    foreach ($directory in @($unpacked, $portable)) {
        Assert-Offline
        $output = Join-Path $directory '.runtime/session/otta-smoke.json'
        Test-PackagedSmoke (Join-Path $directory 'OT-TA.exe') $output (Join-Path $evidence "$(Split-Path -Leaf $directory)-smoke.json")
        # Confirm shutdown released the file and a second process can start at the same location.
        Move-Item -LiteralPath $output -Destination (Join-Path $evidence "$(Split-Path -Leaf $directory)-first-run.json")
        Test-PackagedSmoke (Join-Path $directory 'OT-TA.exe') $output (Join-Path $evidence "$(Split-Path -Leaf $directory)-restart.json")
    }
    Assert-Offline
    Assert-Hash 'package-lock.json' $LockSha256
    Write-Host 'Offline candidate verification passed. Complete physical USB and office printer acceptance separately.'
} finally {
    foreach ($name in $previousEnvironment.Keys) {
        [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
    }
    Pop-Location
}
