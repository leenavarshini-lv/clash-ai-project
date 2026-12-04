#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Building frontend..."
cd "$ROOT_DIR/frontend"
npm install
npm run build

echo "Installing backend dependencies..."
cd "$ROOT_DIR/backend"
pip install -r requirements.txt

echo "Build complete. Start with: cd backend && uvicorn app.main:app --host 0.0.0.0 --port \${PORT:-8000}"
