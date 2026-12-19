#!/bin/sh
set -e
alembic upgrade head
if [ "${AUTO_SEED:-false}" = "true" ]; then
  python -m app.seed
fi
# WEB_CONCURRENCY API processes (default 2). Sessions, rate limits and caches live in Postgres, so any number is safe.
exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers "${WEB_CONCURRENCY:-2}" --timeout-keep-alive 30 --no-access-log --proxy-headers --forwarded-allow-ips="*"
