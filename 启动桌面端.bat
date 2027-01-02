@echo off
setlocal
set "HERE=%~dp0"
set "ELECTRON=%HERE%desktop\node_modules\electron\dist\electron.exe"
if exist "%ELECTRON%" (
  start "" "%ELECTRON%" "%HERE%desktop"
  exit /b 0
)
echo [Tonari] Electron runtime not found. Installing (needs Node.js 22+ and network)...
cd /d "%HERE%desktop"
if not exist node_modules\electron (
  set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
  call npm install --no-audit --no-fund
)
if not exist "%ELECTRON%" (
  set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
  call node node_modules\electron\install.js
)
if not exist "%ELECTRON%" (
  echo Install failed. Please install Node.js 22+, then run: cd desktop ^&^& npm install
  pause
  exit /b 1
)
start "" "%ELECTRON%" "%HERE%desktop"
endlocal
