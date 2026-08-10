@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
title Encrypted Chat Server
cd /d "%~dp0server"

:: Check Node.js
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [X] Node.js not found. Install: https://nodejs.org
    pause
    exit /b 1
)

:: Check node_modules
if not exist "node_modules" (
    echo [i] Installing dependencies...
    call npm install
)

:: Check client/dist
if not exist "..\client\dist\index.html" (
    echo [X] client\dist\ not found. Run: cd client ^&^& npm run build
    pause
    exit /b 1
)

echo.
echo =========================================
echo     Encrypted Chat - Quick Start
echo =========================================
echo.
echo [1/2] Starting server...

start "ChatServer" cmd /k "npx tsx src/index.ts"

:: Wait for server
echo Waiting for server (5s)...
timeout /t 5 /nobreak >nul

:: Verify server
curl -s -o NUL http://localhost:3000 2>nul
if %errorlevel% neq 0 (
    echo [!] Server may not be ready, check the other window.
    echo     Tunnel will still be attempted...
)

echo [2/2] Creating public tunnel...
echo.
echo +-----------------------------------------------+
echo ^|  Open this URL on both phone and PC:           ^|
echo ^|  (wait a few seconds for the address...)       ^|
echo +-----------------------------------------------+
echo.

:: SSH tunnel
ssh -p 443 -o StrictHostKeyChecking=no -o ConnectTimeout=10 -R0:localhost:3000 a.pinggy.io 2>&1

if %errorlevel% neq 0 (
    echo.
    echo +-----------------------------------------------+
    echo ^|  X  Tunnel failed                              ^|
    echo ^|                                                ^|
    echo ^|  Check:                                        ^|
    echo ^|  1. Internet connection                        ^|
    echo ^|  2. Is pinggy.io reachable?                    ^|
    echo ^|                                                ^|
    echo ^|  LAN fallback:                                 ^|
    echo +-----------------------------------------------+
    echo.
    echo LAN addresses:
    for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
        echo   http://%%a:3000
    )
)

echo.
echo Tunnel disconnected. Press any key to exit...
pause >nul
