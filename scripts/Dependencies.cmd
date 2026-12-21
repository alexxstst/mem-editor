@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0dependencies.ps1" -Check
if errorlevel 2 goto done
if not errorlevel 1 goto done
choice /M "Install missing components"
if errorlevel 2 goto done
powershell.exe -NoProfile -File "%~dp0dependencies.ps1" -Install
:done
pause
