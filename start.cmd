@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 set "PATH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin;%PATH%"
if not exist node_modules\express (
 node .tools\npm\bin\npm-cli.js ci
 if errorlevel 1 exit /b 1
)
node scripts\setup.js
if errorlevel 1 exit /b 1
node server\index.js
