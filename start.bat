@echo off
title ABYSS LANTERN - local server (close this window to stop)
cd /d "%~dp0"

REM open the browser a moment after the server is up
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8080"

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8080 --bind 127.0.0.1
  goto end
)

where py >nul 2>nul
if %errorlevel%==0 (
  py -m http.server 8080 --bind 127.0.0.1
  goto end
)

echo No Python found - trying Node instead.
npx --yes http-server -p 8080 -a 127.0.0.1 .

:end
pause
