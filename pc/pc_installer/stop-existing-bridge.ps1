$ErrorActionPreference = 'SilentlyContinue'

# Stop both the dev bridge (python/pythonw running pc_bridge.py) and any
# previously installed standalone bridge before install/uninstall.
Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -in @('python.exe', 'pythonw.exe') -and $_.CommandLine -like '*pc_bridge.py*') -or
    ($_.Name -eq 'VoiceTyperPCBridge.exe')
} | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
}

# Wait until every bridge process has actually exited. Port loss is not enough:
# DLL handles can outlive the socket briefly and then block installer file
# replacement / uninstall deletion.
$deadline = (Get-Date).AddSeconds(10)
while ((Get-Date) -lt $deadline) {
    $remaining = @(Get-CimInstance Win32_Process | Where-Object {
        ($_.Name -in @('python.exe', 'pythonw.exe') -and $_.CommandLine -like '*pc_bridge.py*') -or
        ($_.Name -eq 'VoiceTyperPCBridge.exe')
    })
    if ($remaining.Count -eq 0) { break }
    Start-Sleep -Milliseconds 200
}

# Give Windows a moment to release port 8765.
$deadline = (Get-Date).AddSeconds(8)
while ((Get-Date) -lt $deadline) {
    $client = New-Object System.Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', 8765); $busy = $true } catch { $busy = $false }
    $client.Close()
    if (-not $busy) { break }
    Start-Sleep -Milliseconds 300
}
