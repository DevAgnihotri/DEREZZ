@echo off
rem Starts Django on port 8000 and Vite on port 3000 in separate windows.
rem Missing backend/.venv and frontend/node_modules dependencies are installed first.

setlocal
set "ROOT=%~dp0"

if /i "%~1"=="api" goto api
if /i "%~1"=="web" goto web

echo Starting Derez...
start "Derez Backend (Django, port 8000)" cmd /k ""%~f0" api"
start "Derez Frontend (Vite, port 3000)" cmd /k ""%~f0" web"
echo.
echo   Backend: http://localhost:8000/health
echo   Frontend: http://localhost:3000
echo.
echo Opening the site shortly...
timeout /t 12 /nobreak >nul
start "" http://localhost:3000
goto :eof

:api
title Derez Backend - Django
cd /d "%ROOT%backend"
if not exist ".venv\Scripts\python.exe" (
  echo Setting up the backend for the first time...
  python -m venv .venv || goto api_error
  .venv\Scripts\python -m pip install --upgrade pip || goto api_error
  .venv\Scripts\python -m pip install -e ".[dev]" || goto api_error
)
rem Load KEY=value lines from the root .env into this backend process only.
if exist "%ROOT%.env" (
  for /f "usebackq eol=# tokens=1,* delims==" %%a in ("%ROOT%.env") do set "%%a=%%b"
)
.venv\Scripts\python manage.py runserver 8000
goto :eof

:api_error
echo Backend setup failed.
goto :eof

:web
title Derez Frontend - Vite
cd /d "%ROOT%frontend"
if not exist "node_modules" (
  echo Installing frontend packages for the first time...
  call npm ci || goto web_error
)
call npm run dev -- --host 127.0.0.1 --port 3000
goto :eof

:web_error
echo Frontend setup failed.
goto :eof
