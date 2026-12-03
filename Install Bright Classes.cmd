@echo off
rem Double-click to install Bright Classes into one of your Obsidian vaults.
if not exist "%~dp0install.ps1" (
  echo This file was opened from inside the zip. Close this window, right-click the zip, choose Extract All, then double-click Install Bright Classes.cmd in the extracted folder.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
pause
