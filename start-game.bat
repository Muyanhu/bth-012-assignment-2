@echo off
rem Launcher: checks for Node.js, then opens the game through a local server so file:// module restrictions do not apply.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js, then run this file again.
  pause
  exit /b 1
)
node server.mjs --open
