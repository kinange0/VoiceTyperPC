@echo off
setlocal
cd /d "%~dp0"
title VoiceTyperPC - Pair phone
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0pair_phone.ps1"
