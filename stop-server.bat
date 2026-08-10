@echo off
chcp 65001 >nul
echo 停止加密通讯服务...

:: 停止 Node.js 服务器进程（tsx/node）
taskkill /FI "WINDOWTITLE eq Encrypted Chat Server" /F 2>nul
taskkill /FI "WINDOWTITLE eq ChatServer" /F 2>nul

:: 停止占用 3000 端口的进程
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :3000 ^| findstr LISTENING') do (
    taskkill /PID %%a /F 2>nul
)

:: 停止 SSH 隧道
taskkill /IM ssh.exe /F 2>nul

echo.
echo 已停止所有相关进程。
pause
