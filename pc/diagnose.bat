@echo off
setlocal
cd /d "%~dp0"
title VoiceTyperPC - Diagnostics
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0diagnose.ps1"
