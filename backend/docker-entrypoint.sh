#!/bin/sh
set -e

# Apply pending database migrations before starting the API.
# Set SKIP_MIGRATIONS=true to disable (e.g. when running several replicas).
if [ "${SKIP_MIGRATIONS:-false}" != "true" ]; then
  echo "[entrypoint] applying database migrations..."
  npx --no-install prisma migrate deploy
fi

# Optional one-shot seed on first start: SEED_ON_START=true (skipped if data already exists).
if [ "${SEED_ON_START:-false}" = "true" ]; then
  echo "[entrypoint] seeding database (skipped automatically if data exists)..."
  node dist/database/seed.js || echo "[entrypoint] seed failed, continuing"
fi

exec "$@"
