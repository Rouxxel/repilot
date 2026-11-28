@echo off
REM Repilot — Reonic Site Visit Copilot Backend Startup Script (Windows)

echo Repilot Backend - Local Setup
echo =============================

python --version >nul 2>&1
if errorlevel 1 (
    echo Python is not installed. Please install Python 3.12+ and try again.
    pause
    exit /b 1
)

python --version

if not exist "venv" (
    echo Creating virtual environment...
    python -m venv venv
)

echo Activating virtual environment...
call venv\Scripts\activate.bat

echo Installing dependencies...
pip install -r requirements.txt

if not exist ".env" (
    echo Creating .env from .env.example...
    copy .env.example .env
)

if not exist "logs" mkdir logs
if not exist "data\uploads" mkdir data\uploads
if not exist "data\store" mkdir data\store

echo.
echo Setup complete! Select run mode:
echo 1. Development mode (hot reload)
echo 2. Production mode
echo 3. Docker Compose mode
echo.
set /p choice="Enter choice (1-3): "

if "%choice%"=="1" (
    uvicorn main:app --host 0.0.0.0 --port 8000 --reload
) else if "%choice%"=="2" (
    python main.py
) else if "%choice%"=="3" (
    docker compose up --build
) else (
    uvicorn main:app --host 0.0.0.0 --port 8000 --reload
)

pause
