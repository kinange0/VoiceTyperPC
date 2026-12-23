param(
    [string]$PairEndpoint,
    [string]$PairCode,
    [string]$ConnectEndpoint,
    [switch]$Wireless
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

function Get-UsbSerial {
    foreach ($line in (& $adb devices)) {
        if ($line -match '^([^\s:]+)\s+device\b' -and $Matches[1] -notlike 'emulator-*') {
            return $Matches[1]
        }
    }
    return $null
}

function Get-PhoneWifiIp([string]$Serial) {
    $probes = @(
        @('shell', 'ip', '-f', 'inet', 'addr', 'show', 'wlan0'),
        @('shell', 'ip', 'addr', 'show', 'wlan0'),
        @('shell', 'ifconfig', 'wlan0'),
        @('shell', 'ip', 'route', 'get', '8.8.8.8')
    )
    foreach ($probe in $probes) {
        $output = (& $adb -s $Serial @probe 2>$null) -join "`n"
        if ($output -match 'inet\s+(?:addr:)?(\d{1,3}(?:\.\d{1,3}){3})') {
            return $Matches[1]
        }
        if ($output -match '\bsrc\s+(\d{1,3}(?:\.\d{1,3}){3})') {
            return $Matches[1]
        }
    }
    return $null
}

function Save-WirelessEndpoint([string]$Endpoint) {
    try {
        $dir = Join-Path $env:LOCALAPPDATA 'VoiceTyperPC'
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        @{
            endpoint = $Endpoint
            updatedAt = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
        } | ConvertTo-Json | Set-Content (Join-Path $dir 'wireless.json') -Encoding ascii
    } catch {
        Write-Host '  [WARN] Could not save the wireless endpoint for the background bridge.' -ForegroundColor Yellow
    }
}

function Set-WirelessAdb {
    Write-Host ''
    Write-Host '  USB -> Wi-Fi setup (no pairing code)' -ForegroundColor Cyan
    Write-Host '  The phone must be connected by USB with USB debugging allowed.'
    Write-Host ''

    $usb = Get-UsbSerial
    if (-not $usb) {
        $devices = (& $adb devices) -join "`n"
        if ($devices -match ':\d+\s+device') {
            Write-Host '  Already connected over Wi-Fi. Nothing to do.' -ForegroundColor Green
            Show-Devices
            return $true
        }
        Write-Host '  [ERROR] No authorized USB phone found.' -ForegroundColor Yellow
        Write-Host '  1. Connect a USB data cable (not charge-only).'
        Write-Host '  2. Enable Developer options -> USB debugging.'
        Write-Host '  3. Unlock the phone and accept the RSA prompt.'
        Show-Devices
        return $false
    }

    $ip = Get-PhoneWifiIp $usb
    if (-not $ip) {
        Write-Host '  [ERROR] Could not read the phone Wi-Fi IP.' -ForegroundColor Yellow
        Write-Host '  Connect the phone to the same Wi-Fi network as the PC, then retry.'
        return $false
    }

    $endpoint = "${ip}:5555"
    Write-Host "  Phone: $usb"
    Write-Host "  Wi-Fi: $endpoint"
    Write-Host '  Switching ADB to TCP/IP...'
    & $adb -s $usb tcpip 5555 | Out-Host
    if ($LASTEXITCODE -ne 0) {
        Write-Host '  [ERROR] adb tcpip failed. Keep USB connected and retry.' -ForegroundColor Yellow
        return $false
    }

    Start-Sleep -Seconds 2
    $connected = $false
    for ($i = 0; $i -lt 8; $i++) {
        $out = (& $adb connect $endpoint 2>&1) -join ' '
        Write-Host "  $out"
        if ($out -match 'connected to|already connected') {
            $connected = $true
            break
        }
        Start-Sleep -Milliseconds 800
    }
    if (-not $connected) {
        Write-Host '  [ERROR] Could not connect over Wi-Fi. Keep USB connected and retry.' -ForegroundColor Yellow
        return $false
    }

    Start-Sleep -Seconds 1
    & $adb -s $endpoint reverse tcp:8765 tcp:8765 | Out-Host
    Save-WirelessEndpoint $endpoint

    Write-Host ''
    Write-Host '  Wireless ADB is ready.' -ForegroundColor Green
    Write-Host '  You can unplug the USB cable. Open VoiceTyperPC and it will reconnect.'
    Write-Host '  The background bridge saves this endpoint and reconnects after a PC reboot.'
    Show-Devices
    return $true
}

Write-Host ''
Write-Host '  ============================================================'
Write-Host '   VoiceTyperPC - Phone pairing / connection helper'
Write-Host '  ============================================================'

if ($Wireless) {
    $null = Set-WirelessAdb
    Write-Host ''
    Read-Host 'Press Enter to close'
    exit 0
}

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
    Write-Host '  4) Set up Wi-Fi from a USB cable (recommended, no pairing code)'
    Write-Host ''
    $choice = Read-Host '  Choose 1, 2, 3 or 4'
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
        '4' {
            $null = Set-WirelessAdb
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
