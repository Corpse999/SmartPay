@echo off
chcp 65001 >nul
setlocal
title SmartPay Launcher

set "ROOT=%~dp0"
set "BACKEND=%ROOT%backend"
set "NSPK=%ROOT%nspk"
set "FRONTEND=%ROOT%frontend"
set "VENV_DIR=%BACKEND%\.venv"
set "VENV=%VENV_DIR%\Scripts"
set "REQ_STAMP=%VENV_DIR%\requirements.stamp"
set "REQ_ALL=%VENV_DIR%\requirements.all"
set "NPM_STAMP=%FRONTEND%\node_modules\.smartpay-lock.stamp"

echo =====================================
echo       ЗАПУСК SMARTPAY
echo =====================================

rem ---------- 1. Python ----------
echo.
echo [1/6] ПОИСК PYTHON 3.11+...

set "PY="
py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
if not errorlevel 1 set "PY=py -3"
if defined PY goto :python_found

python -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
if not errorlevel 1 set "PY=python"
if defined PY goto :python_found

echo Ошибка: не найден Python 3.11 или новее.
echo Установите его с https://www.python.org/downloads/
echo и отметьте галочку "Add python.exe to PATH".
goto :fail

:python_found
for /f "delims=" %%v in ('%PY% --version 2^>^&1') do echo Найден: %%v

rem ---------- 2. venv ----------
echo.
echo [2/6] ВИРТУАЛЬНОЕ ОКРУЖЕНИЕ...

if exist "%VENV%\python.exe" (
    "%VENV%\python.exe" -c "pass" >nul 2>&1
    if not errorlevel 1 goto :venv_ok
    echo Окружение повреждено, пересоздаю...
    %PY% -m venv --clear "%VENV_DIR%"
) else (
    echo Создаю backend\.venv ...
    %PY% -m venv "%VENV_DIR%"
)
if errorlevel 1 (
    echo Ошибка: не удалось создать виртуальное окружение.
    goto :fail
)
if exist "%REQ_STAMP%" del "%REQ_STAMP%"

:venv_ok
echo Окружение готово: backend\.venv

rem ---------- 3. Python deps ----------
echo.
echo [3/6] PYTHON-ЗАВИСИМОСТИ...

copy /b /y "%BACKEND%\requirements.txt" + "%NSPK%\requirements.txt" "%REQ_ALL%" >nul
if exist "%REQ_STAMP%" (
    fc /b "%REQ_ALL%" "%REQ_STAMP%" >nul 2>&1
    if not errorlevel 1 (
        echo Уже установлены.
        goto :pydeps_ok
    )
)

"%VENV%\python.exe" -m pip install --disable-pip-version-check -r "%BACKEND%\requirements.txt" -r "%NSPK%\requirements.txt"
if errorlevel 1 (
    echo Ошибка: не удалось установить Python-зависимости.
    goto :fail
)
copy /y "%REQ_ALL%" "%REQ_STAMP%" >nul

:pydeps_ok

rem ---------- 4. Node deps ----------
echo.
echo [4/6] NODE.JS И FRONTEND-ЗАВИСИМОСТИ...

where npm >nul 2>&1
if errorlevel 1 (
    echo Ошибка: не найден Node.js / npm.
    echo Установите Node.js 20+ с https://nodejs.org/
    goto :fail
)
for /f "delims=" %%v in ('node --version 2^>^&1') do echo Найден Node.js %%v

if exist "%NPM_STAMP%" (
    fc /b "%FRONTEND%\package-lock.json" "%NPM_STAMP%" >nul 2>&1
    if not errorlevel 1 (
        echo Уже установлены.
        goto :npmdeps_ok
    )
)

pushd "%FRONTEND%"
call npm install
set "NPM_ERR=%errorlevel%"
popd
if not "%NPM_ERR%"=="0" (
    echo Ошибка: npm install завершился с ошибкой.
    goto :fail
)
copy /y "%FRONTEND%\package-lock.json" "%NPM_STAMP%" >nul

:npmdeps_ok

rem ---------- 5. Servers ----------
echo.
echo [5/6] ЗАПУСК КАССЫ НСПК (8001) И BACKEND (8000)...

start "KASSA - 8001" cmd /k "cd /d "%NSPK%" && "%VENV%\python.exe" -m uvicorn nspk_app.main:app --host 0.0.0.0 --port 8001"
timeout /t 2 /nobreak >nul
start "BACKEND - 8000" cmd /k "cd /d "%BACKEND%" && "%VENV%\python.exe" -m uvicorn app.main:app --host 0.0.0.0 --port 8000"
timeout /t 2 /nobreak >nul

echo.
echo [6/6] ЗАПУСК FRONTEND (3000)...

start "FRONTEND - 3000" cmd /k "cd /d "%FRONTEND%" && npm run dev -- --hostname 0.0.0.0"

echo.
echo =====================================
echo         ВСЕ СЕРВИСЫ ЗАПУЩЕНЫ
echo =====================================
echo.
echo ПРИЛОЖЕНИЕ: http://localhost:3000
echo КАССА:      http://localhost:8001
echo BACKEND:    http://localhost:8000/docs
echo.
echo Для доступа с телефона в той же Wi-Fi сети
echo используй IP компьютера, например http://192.168.1.100:3000
echo.
pause
exit /b 0

:fail
echo.
echo Запуск прерван.
pause
exit /b 1
