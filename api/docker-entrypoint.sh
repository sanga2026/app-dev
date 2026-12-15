#!/bin/sh
# Start-up for the API container: bring the database up to date, then run.
# Migrations and seeds connect as the database OWNER (DB_USERNAME); the API
# itself connects as the restricted banking_os_app role when RLS_ENFORCED=true.
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[start] applying database migrations…"
  node node_modules/typeorm/cli.js migration:run -d dist/config/data-source.js
fi

# Seeds only add or sync reference data (roles, messages, plans, chart of
# accounts) and never overwrite a bank's own records — safe on every start.
if [ "${RUN_SEEDS:-true}" = "true" ]; then
  echo "[start] syncing reference data…"
  node dist/database/seeds/run-seeds.js
fi

echo "[start] starting Banking OS API"
exec node dist/main
