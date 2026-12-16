#!/usr/bin/env bash
# Lance Billybrary avec la config de .env
cd "$(dirname "$0")"
set -a; [ -f .env ] && . ./.env; set +a
exec .venv/bin/uvicorn app.main:app --host "${BILLYBRARY_HOST:-0.0.0.0}" --port "${BILLYBRARY_PORT:-8420}" --proxy-headers
