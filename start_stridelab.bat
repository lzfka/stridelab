@echo off
title StrideLab — Personal Running Analytics
set "PATH=C:\Program Files\nodejs;%PATH%"
echo Starting StrideLab Backend & Frontend...
echo.
start "StrideLab Backend" cmd /k "cd /d "%~dp0" && .venv\Scripts\python.exe -m uvicorn execution.api:app --host 127.0.0.1 --port 8000 --reload"
timeout /t 2 /nobreak >nul
start "StrideLab Frontend" cmd /k "set PATH=C:\Program Files\nodejs;%PATH% && cd /d "%~dp0frontend" && npm run dev -- --host"
timeout /t 3 /nobreak >nul
start http://localhost:5173
echo StrideLab is opening at http://localhost:5173
echo Tip: Look at the Frontend window for the "Network: http://192.168.x.x:5173" link to open StrideLab on your phone over Wi-Fi!
