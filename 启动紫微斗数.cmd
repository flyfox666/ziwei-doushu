@echo off
cd /d "%~dp0"
set NEXT_TELEMETRY_DISABLED=1
if not exist ".next\BUILD_ID" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
echo Open http://127.0.0.1:3000/chart
call npm.cmd start -- --hostname 127.0.0.1 --port 3000
:failed
if errorlevel 1 pause
