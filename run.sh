#!/bin/sh
# Устанавливает зависимости, собирает интерфейс и запускает приложение на http://127.0.0.1:8000
set -e
cd "$(dirname "$0")"

if [ ! -x backend/.venv/bin/python ]; then
  if command -v uv >/dev/null 2>&1; then
    uv venv -p 3.12 backend/.venv
    uv pip install -p backend/.venv/bin/python -r backend/requirements.txt
  else
    python3.12 -m venv backend/.venv
    backend/.venv/bin/pip install -r backend/requirements.txt
  fi
fi

if command -v npm >/dev/null 2>&1; then
  (cd frontend && npm install && npm run build)
else
  (cd frontend && deno install && deno task build)
fi

exec backend/.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port "${PORT:-8000}"
