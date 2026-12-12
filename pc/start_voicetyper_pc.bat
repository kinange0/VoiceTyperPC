@echo off
setlocal
cd /d "%~dp0"
title VoiceTyperPC -- PC Bridge (ws://127.0.0.1:8765)

if exist ".venv\Scripts\python.exe" (
    set "PY=.venv\Scripts\python.exe"
) else (
    set "PY=python"
)

echo [Start] Using %PY%
"%PY%" -u pc_bridge.py %*
echo.
echo [Start] Bridge stopped.
pause
