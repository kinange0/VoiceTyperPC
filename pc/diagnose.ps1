$ErrorActionPreference = 'SilentlyContinue'
$adb = Join-Path $PSScriptRoot 'platform-tools\adb.exe'
if (-not (Test-Path $adb)) {
    $cmd = Get-Command adb -ErrorAction SilentlyContinue
    if ($cmd) { $adb = $cmd.Source }
}

Write-Host ''
Write-Host '  ============================================================'
Write-Host '   VoiceTyperPC - Diagnostics'
Write-Host '  ============================================================'
Write-Host ''

Write-Host '  [1] ADB devices:'
if ($adb -and (Test-Path $adb)) {
    & $adb devices -l
} else {
    Write-Host '      adb.exe NOT FOUND (re-run the installer).'
}

Write-Host ''
Write-Host '  [2] Port 8765 listener:'
$listener = Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -First 1
if ($listener) {
    $proc = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
    Write-Host ("      LISTENING on {0}:{1} (PID {2}, {3})" -f $listener.LocalAddress, $listener.LocalPort, $listener.OwningProcess, $proc.ProcessName)
} else {
    Write-Host '      NOT LISTENING - start "VoiceTyperPC Bridge" from the Start Menu.'
}

Write-Host ''
Write-Host '  [3] Saved Wi-Fi endpoint:'
$wirelessFile = Join-Path $env:LOCALAPPDATA 'VoiceTyperPC\wireless.json'
if (Test-Path $wirelessFile) {
    Get-Content $wirelessFile
} else {
    Write-Host '      Not configured yet. Use Start Menu -> VoiceTyperPC -> Set up wireless (USB).'
}

Write-Host ''
Write-Host '  [4] ADB reverse tunnels:'
if ($adb -and (Test-Path $adb)) {
    $devices = (& $adb devices) | Where-Object { $_ -match '\sdevice$' } | ForEach-Object { ($_ -split '\s+')[0] }
    if ($devices) {
        foreach ($serial in $devices) {
            Write-Host "      $serial"
            & $adb -s $serial reverse --list
        }
    } else {
        Write-Host '      No authorized device, so no tunnel can exist.'
    }
} else {
    Write-Host '      adb.exe NOT FOUND (re-run the installer).'
}

Write-Host ''
Write-Host '  [5] Bridge process:'
$bridges = Get-CimInstance Win32_Process | Where-Object {
    $_.Name -eq 'VoiceTyperPCBridge.exe' -or
    ($_.Name -in @('python.exe', 'pythonw.exe') -and $_.CommandLine -like '*pc_bridge.py*')
}
if ($bridges) {
    $bridges | ForEach-Object { Write-Host ("      PID {0}: {1}" -f $_.ProcessId, $_.CommandLine) }
} else {
    Write-Host '      NOT RUNNING.'
}

Write-Host ''
Write-Host '  [6] Last 20 log lines:'
$log = Join-Path $env:LOCALAPPDATA 'VoiceTyperPC\bridge.log'
if (Test-Path $log) {
    Get-Content $log -Tail 20
} else {
    Write-Host '      No log yet (it is created when the bridge starts silently).'
}
Write-Host ''
Read-Host 'Press Enter to close'
