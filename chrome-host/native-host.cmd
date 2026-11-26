@echo off
where node >nul 2>nul
if %errorlevel%==0 (
  node "%~dp0native-host.mjs"
) else (
  "C:\Program Files\nodejs\node.exe" "%~dp0native-host.mjs"
)
