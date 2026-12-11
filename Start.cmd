@echo off
setlocal
cd /d "%~dp0"
where npm >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22 from nodejs.org to build the game.
  pause
  exit /b 1
)
if not exist node_modules\esbuild\package.json call npm ci --no-audit --no-fund
if errorlevel 1 exit /b 1
python server.py %*
