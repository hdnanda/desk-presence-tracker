@echo off
title Desk Presence Tracker
cd /d "%~dp0"

echo Starting Desk Presence Tracker...
where node >nul 2>nul
if %errorlevel% equ 0 (
    node server.js
    goto :eof
)

where python >nul 2>nul
if %errorlevel% equ 0 (
    echo Launching with Python http.server...
    start http://localhost:8000
    python -m http.server 8000
    goto :eof
)

echo Neither Node.js nor Python was found on PATH.
echo Please run a local web server in this directory to use the PWA.
pause
