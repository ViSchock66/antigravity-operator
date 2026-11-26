@echo off
where node >nul 2>nul
if %errorlevel%==0 (
  node "%~dp0native-host.mjs" firefox
) else (
  "C:\Program Files\nodejs\node.exe" "%~dp0native-host.mjs" firefox
)
