@echo off
chcp 65001 >nul
title Project Launcher

set "ROOT=%~dp0"
set "BACKEND=%ROOT%backend"
set "NSPK=%ROOT%nspk"
set "FRONTEND=%ROOT%frontend"
set "VENV=%BACKEND%\.venv\Scripts"

echo =====================================
echo       ЗАПУСК ВСЕХ СЕРВЕРОВ
echo =====================================

echo.
echo [1/4] ПРОВЕРКА ЗАВИСИМОСТЕЙ...

if not exist "%VENV%\uvicorn.exe" (
    echo Ошибка: виртуальное окружение не найдено!
    pause
    exit /b 1
)

cd /d "%BACKEND%"
"%VENV%\pip.exe" install -r "%NSPK%\requirements.txt"

echo.
echo [2/4] ЗАПУСК КАССЫ (8001)...

start "KASSA - 8001" cmd /k "cd /d "%NSPK%" && "%VENV%\uvicorn.exe" nspk_app.main:app --host 0.0.0.0 --port 8001"

timeout /t 2 /nobreak >nul

echo.
echo [3/4] ЗАПУСК BACKEND (8000)...

start "BACKEND - 8000" cmd /k "cd /d "%BACKEND%" && "%VENV%\uvicorn.exe" app.main:app --host 0.0.0.0 --port 8000"

timeout /t 2 /nobreak >nul

echo.
echo [4/4] ЗАПУСК FRONTEND (3000)...

start "FRONTEND - 3000" cmd /k "cd /d "%FRONTEND%" && npm install && npm run dev -- --hostname 0.0.0.0"

echo.
echo =====================================
echo         ВСЕ КОМАНДЫ ЗАПУЩЕНЫ
echo =====================================
echo.
echo KASSA:    http://localhost:8001
echo BACKEND:  http://localhost:8000
echo FRONTEND: http://localhost:3000
echo.
echo ВАЖНО:
echo Для доступа с телефона используй IP компьютера,
echo например http://192.168.1.100:3000
echo.
pause
