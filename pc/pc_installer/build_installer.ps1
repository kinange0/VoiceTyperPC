$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $here
Set-Location $root

$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) {
    throw "Missing venv Python: $python`nCreate it with: uv venv .venv; uv pip install -r requirements-pc.txt pyinstaller"
}

$platformAdb = Join-Path $root 'platform-tools\adb.exe'
if (-not (Test-Path $platformAdb)) {
    throw "Missing bundled adb: $platformAdb`nCopy platform-tools (adb.exe, AdbWinApi.dll, AdbWinUsbApi.dll) into the project first."
}

$iss = Join-Path $here 'VoiceTyperPC.iss'
$version = ([regex]::Match((Get-Content $iss -Raw), '#define MyAppVersion "([^"]+)"')).Groups[1].Value
if (-not $version) { throw "Could not read MyAppVersion from $iss" }

$spec = Join-Path $here 'voice_typer_bridge.spec'
$dist = Join-Path $root 'dist\pyinstaller'
$work = Join-Path $root 'build\pyinstaller'

Write-Host ''
Write-Host "  VoiceTyperPC installer build - v$version"
Write-Host '  [1/2] Freezing bridge (windowed, no console, bundled audio probe)...'
& $python -m PyInstaller --noconfirm --clean --distpath $dist --workpath $work $spec
if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed with exit code $LASTEXITCODE" }

$exe = Join-Path $dist 'VoiceTyperPCBridge\VoiceTyperPCBridge.exe'
if (-not (Test-Path $exe)) { throw "Expected bridge exe not found: $exe" }

Write-Host '  [2/2] Building installer...'
$isccCandidates = @(
    "$env:LOCALAPPDATA\Programs\Inno\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "${env:ProgramFiles(x86)}\Inno Setup 7\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 7\ISCC.exe",
    "$env:USERPROFILE\scoop\shims\iscc.exe"
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
    $cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
    if ($cmd) { $iscc = $cmd.Source }
}
if (-not $iscc) {
    throw 'ISCC.exe not found. Install Inno Setup 6/7 (scoop install extras/inno-setup).'
}

& $iscc $iss
if ($LASTEXITCODE -ne 0) { throw "ISCC failed with exit code $LASTEXITCODE" }

$setup = Join-Path $root "dist\installer\VoiceTyperPC-Setup-$version.exe"
if (-not (Test-Path $setup)) { throw "Installer not found: $setup" }
$size = [math]::Round((Get-Item $setup).Length / 1MB, 1)
Write-Host ''
Write-Host "  Done: $setup ($size MB)"
Write-Host ''
