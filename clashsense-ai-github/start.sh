#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -d "$ROOT_DIR/.tools/node/bin" ]; then
  export PATH="$ROOT_DIR/.tools/node/bin:$PATH"
fi

UVICORN_BIN="$ROOT_DIR/backend/.venv/bin/uvicorn"
if [ ! -x "$UVICORN_BIN" ]; then
  UVICORN_BIN="uvicorn"
fi

echo "Starting ClashSense AI Backend (FastAPI on http://127.0.0.1:8000)..."
(
  cd "$ROOT_DIR/backend"
  exec "$UVICORN_BIN" app.main:app --host 127.0.0.1 --port 8000
) &
BACKEND_PID=$!

echo "Starting ClashSense AI Frontend (Vite on http://127.0.0.1:5173)..."
(
  cd "$ROOT_DIR/frontend"
  exec npm run dev -- --host 127.0.0.1 --port 5173
) &
FRONTEND_PID=$!

cleanup() {
  kill "$BACKEND_PID" "$FRONTEND_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

wait "$BACKEND_PID" "$FRONTEND_PID"
