param(
    [Parameter(Mandatory = $true)][string]$Pythonw,
    [Parameter(Mandatory = $true)][string]$Python,
    [Parameter(Mandatory = $true)][string]$Script
)

$ErrorActionPreference = 'Stop'
$port = 8765
$appName = 'VoiceTyperPC Bridge'
$workDir = Split-Path -Parent $Script
$lnkDir = [Environment]::GetFolderPath('Startup')
$lnk = Join-Path $lnkDir ($appName + '.lnk')
$bridgeArgs = '-u "' + $Script + '"'

Write-Host ''
Write-Host '  ============================================================'
Write-Host '   VoiceTyperPC - ONE-TIME SILENT BACKGROUND SETUP'
Write-Host '  ============================================================'
Write-Host ''

# 1. Dependency check
Write-Host '  [1/5] Checking bridge dependency...'
& $Python -c 'import websockets' 2>$null
if ($LASTEXITCODE -ne 0) {
    throw "Missing 'websockets'. Run: pip install -r requirements-pc.txt"
}
Write-Host '        websockets OK'

# 2. Stop any existing bridge instance (foreground or previously installed)
Write-Host '  [2/5] Stopping any running bridge instance...'
$procs = @(Get-CimInstance Win32_Process | Where-Object {
    $_.Name -in @('python.exe', 'pythonw.exe') -and $_.CommandLine -like '*pc_bridge.py*'
})
foreach ($p in $procs) {
    Write-Host ('        Stopping PID ' + $p.ProcessId)
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
}
if ($procs.Count -gt 0) { Start-Sleep -Seconds 2 }

# 3. Wait for the port to be released before launching the new instance
$deadline = (Get-Date).AddSeconds(10)
while ((Get-Date) -lt $deadline) {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $port); $busy = $true } catch { $busy = $false }
    $client.Close()
    if (-not $busy) { break }
    Start-Sleep -Milliseconds 500
}

# 4. Register silent auto-start in the per-user Startup folder (no admin required)
Write-Host '  [3/5] Registering silent auto-start...'
$wsh = New-Object -ComObject WScript.Shell
$sc = $wsh.CreateShortcut($lnk)
$sc.TargetPath = $Pythonw
$sc.Arguments = $bridgeArgs
$sc.WorkingDirectory = $workDir
$sc.WindowStyle = 7
$sc.Description = 'VoiceTyperPC silent PC bridge (auto-start at logon)'
$sc.Save()
Write-Host ('        Shortcut: ' + $lnk)

# 5. Start it immediately, fully detached, with no console window.
# ShellExecute-style launch matters: a plain Process.Start from this console
# would inherit the console's stdout pipe; when that pipe closes, the bridge's
# print() calls would crash client handlers. Detached means sys.stdout is None,
# so pc_bridge.py routes diagnostics to %LOCALAPPDATA%\VoiceTyperPC\bridge.log.
Write-Host '  [4/5] Starting bridge silently...'
$p = Start-Process -FilePath $Pythonw -ArgumentList $bridgeArgs -WorkingDirectory $workDir -WindowStyle Hidden -PassThru
Write-Host ('        Started PID ' + $p.Id)

# 6. Verify it is listening (startup also probes ADB/VB-CABLE, so allow time)
Write-Host '  [5/5] Verifying...'
$ok = $false
$deadline = (Get-Date).AddSeconds(25)
while ((Get-Date) -lt $deadline) {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $port); $ok = $true } catch { $ok = $false }
    $client.Close()
    if ($ok) { break }
    Start-Sleep -Milliseconds 500
}
if ($ok) {
    $listener = (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
    Write-Host ('        Bridge is LISTENING on 127.0.0.1:8765 (PID ' + $listener + ')')
} else {
    Write-Host '        WARNING: bridge not listening yet - check the log file below'
}

$log = Join-Path $env:LOCALAPPDATA 'VoiceTyperPC\bridge.log'
Write-Host ''
Write-Host '  Done. The bridge now starts silently at every Windows logon.'
Write-Host ('  Log file: ' + $log)
Write-Host '  To disable: delete the shortcut from the Startup folder.'
Write-Host ''
