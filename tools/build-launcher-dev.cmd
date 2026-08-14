@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat" -arch=x64
if errorlevel 1 exit /b %errorlevel%
for /f "usebackq delims=" %%K in ("%USERPROFILE%\.tauri\skhodka-launcher-dev.key") do set "TAURI_SIGNING_PRIVATE_KEY=%%K"
set "CI=true"
set "CARGO_TARGET_DIR=%~dp0..\launcher\src-tauri\target"
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
call npm run launcher:release:dev -- %1
