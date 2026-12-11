@echo off
setlocal
cd /d "%~dp0"
where npm >nul 2>&1
if errorlevel 1 (
  echo Install Node.js LTS from nodejs.org to host the game.
  pause
  exit /b 1
)
if not exist node_modules\esbuild\package.json goto setup
if not exist node_modules\ws\package.json goto setup
if not exist node_modules\qrcode\package.json goto setup
if not exist node_modules\three\package.json goto setup
if not exist node_modules\three-mesh-bvh\package.json goto setup
goto run
:setup
call npm ci --no-audit --no-fund
if errorlevel 1 goto failed
:run
call npm run lan -- --open
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
