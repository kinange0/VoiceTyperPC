param(
    [string]$PairEndpoint,
    [string]$PairCode,
    [string]$ConnectEndpoint
)

$ErrorActionPreference = 'Stop'
$adb = Join-Path $PSScriptRoot 'platform-tools\adb.exe'
if (-not (Test-Path $adb)) {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd) { $adb = $cmd.Source }
}
if (-not $adb -or -not (Test-Path $adb)) {
    Write-Host ''
    Write-Host '  [ERROR] adb.exe was not found next to this helper.'
    Write-Host '  Re-run the VoiceTyperPC installer to restore platform-tools.'
    Write-Host ''
    Read-Host 'Press Enter to close'
    exit 1
}

function Show-Devices {
    Write-Host ''
    Write-Host '  Current ADB devices:' -ForegroundColor Cyan
    & $adb devices -l
    Write-Host ''
}

Write-Host ''
Write-Host '  ============================================================'
Write-Host '   VoiceTyperPC - Phone pairing / connection helper'
Write-Host '  ============================================================'
Write-Host '  Phone and PC must be on the same Wi-Fi network.'
Write-Host '  Phone: Developer options -> Wireless debugging -> ON.'
Write-Host ''

if ($PairEndpoint -and $PairCode) {
    Write-Host "  Pairing with $PairEndpoint ..."
    & $adb pair $PairEndpoint $PairCode
} elseif ($ConnectEndpoint) {
    Write-Host "  Connecting to $ConnectEndpoint ..."
    & $adb connect $ConnectEndpoint
} else {
    Write-Host '  1) Pair a NEW phone (needs the pairing IP:port + 6-digit code)'
    Write-Host '  2) Connect an ALREADY paired phone (needs IP:port)'
    Write-Host '  3) Just show connected devices'
    Write-Host ''
    $choice = Read-Host '  Choose 1, 2 or 3'
    switch ($choice) {
        '1' {
            $endpoint = Read-Host '  Pairing IP:port (example 192.168.1.20:37123)'
            $code = Read-Host '  6-digit pairing code'
            & $adb pair $endpoint $code
            Start-Sleep -Seconds 2
        }
        '2' {
            $endpoint = Read-Host '  Phone IP:port (from the Wireless debugging screen)'
            & $adb connect $endpoint
        }
    }
}

Show-Devices
if ((& $adb devices) -match 'unauthorized') {
    Write-Host '  A device is UNAUTHORIZED: unlock the phone and accept the RSA prompt.' -ForegroundColor Yellow
}
Write-Host '  If the device appears as "device", open the VoiceTyperPC app and connect.'
Write-Host ''
Read-Host 'Press Enter to close'
