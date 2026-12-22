@echo off
title Pro VR launcher
cd /d "%~dp0"
if exist "%~dp0electron-runtime\electron.exe" (
  echo Starting Pro VR desktop app - real Brave Search + real YouTube screens with in-window login...
  start "" "%~dp0electron-runtime\electron.exe" "%~dp0electron\main.js"
  exit /b
)
echo Pro VR desktop runtime not found. Starting in your web browser instead...
start "Pro VR server" /min cmd /c "python -m http.server 8765 --bind 127.0.0.1"
timeout /t 2 /nobreak >nul
start "" "http://localhost:8765/index.html?mode=desk"
echo Opened laptop mode in your browser.
echo Real Brave Search / YouTube with login need the desktop app - keep the electron-runtime folder next to this file.
timeout /t 5 /nobreak >nul
