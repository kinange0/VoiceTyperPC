@echo off
setlocal
cd /d "%~dp0"
title VoiceTyperPC - Pair / wireless setup
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0pair_phone.ps1" %*
