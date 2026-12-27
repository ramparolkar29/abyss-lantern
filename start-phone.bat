@echo off
title ABYSS LANTERN - phone server (close this window to stop)
cd /d "%~dp0"

echo.
echo Serving this folder on port 8080 across your Wi-Fi.
echo Your PC's IPv4 addresses are listed below - open  http://ONE-OF-THESE:8080
echo on the phone. Both devices must be on the same network.
echo.
echo   IPv4:
ipconfig | findstr /i "IPv4"
echo.
echo First run: Windows may ask to allow Python on the firewall - click Allow,
echo otherwise the phone will just time out. Close this window when you are done;
echo while it runs, anyone on your network can read this folder.
echo.

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 8080 --bind 0.0.0.0
  goto end
)

where py >nul 2>nul
if %errorlevel%==0 (
  py -m http.server 8080 --bind 0.0.0.0
  goto end
)

echo No Python found - trying Node instead.
npx --yes http-server -p 8080 -a 0.0.0.0 .

:end
pause
