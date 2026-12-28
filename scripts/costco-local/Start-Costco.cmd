@echo off
setlocal
cd /d "%~dp0"
set "TEMP=G:\AIRStudio\WorkData\Temp\User"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
if not exist "%TEMP%" mkdir "%TEMP%"
node server.cjs
if errorlevel 1 pause
