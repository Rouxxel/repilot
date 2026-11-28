#!/usr/bin/env bash
set -euo pipefail

# Repilot — Reonic Site Visit Copilot Backend Startup Script

echo "Repilot Backend - Local Setup"
echo "============================="

if ! command -v python3 &> /dev/null; then
    echo "Python 3 is not installed. Please install Python 3.12+ and try again."
    exit 1
fi

echo "Python found: $(python3 --version)"

if [ ! -d "venv" ]; then
    echo "Creating virtual environment..."
    python3 -m venv venv
fi

source venv/bin/activate
pip install -r requirements.txt

if [ ! -f ".env" ]; then
    cp .env.example .env
    echo "Created .env from .env.example — update API keys before live AI runs."
fi

mkdir -p logs data/uploads data/store

echo ""
echo "Select run mode:"
echo "1. Development mode (hot reload)"
echo "2. Production mode"
echo "3. Docker Compose mode"
echo ""
read -r -p "Enter choice (1-3): " choice

case "$choice" in
    1)
        uvicorn main:app --host 0.0.0.0 --port "${SERVER_PORT:-8000}" --reload
        ;;
    2)
        python main.py
        ;;
    3)
        docker compose up --build
        ;;
    *)
        uvicorn main:app --host 0.0.0.0 --port "${SERVER_PORT:-8000}" --reload
        ;;
esac
