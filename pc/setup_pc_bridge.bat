@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title VoiceTyperPC - One-Time Silent Background Setup

set "PYW="
set "PY="
if exist "%~dp0.venv\Scripts\pythonw.exe" (
    set "PYW=%~dp0.venv\Scripts\pythonw.exe"
    set "PY=%~dp0.venv\Scripts\python.exe"
) else (
    for %%F in (pythonw.exe) do set "PYW=%%~$PATH:F"
    for %%F in (python.exe) do set "PY=%%~$PATH:F"
)

if not defined PYW (
    echo  [ERROR] pythonw.exe not found. Create the .venv or install Python first.
    echo.
    pause
    exit /b 1
)

set "SCRIPT=%~dp0pc_bridge.py"
if not exist "%SCRIPT%" (
    echo  [ERROR] pc_bridge.py not found next to this setup file.
    echo.
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup_pc_bridge.ps1" -Pythonw "%PYW%" -Python "%PY%" -Script "%SCRIPT%"
if errorlevel 1 (
    echo.
    echo  Setup failed. See the error above.
    echo.
    pause
    exit /b 1
)
echo.
pause
