#!/bin/sh
# Restore a backup made by backup-now.sh. Run on the SERVER, from deploy/:
#   ./scripts/restore.sh backups/db-20270114-0100.dump [backups/uploads-20270114-0100.tar.gz]
#
# REPLACES the current database (and uploads, if given). The API and web
# are stopped while it runs, and a safety backup of the current state is
# taken first.
set -eu
cd "$(dirname "$0")/.."

DUMP=${1:?usage: restore.sh <db-…dump> [uploads-….tar.gz]}
UPLOADS=${2:-}
[ -f "$DUMP" ] || { echo "no such file: $DUMP" >&2; exit 1; }
set -a; . ./.env; set +a

printf 'This replaces the live database with %s. Type RESTORE to continue: ' "$DUMP"
read -r answer
[ "$answer" = "RESTORE" ] || { echo "cancelled"; exit 1; }

echo "[restore] safety backup of the current state…"
docker compose exec -T backup /scripts/backup-now.sh

echo "[restore] stopping the app…"
docker compose stop web api

# The runtime role lives outside the database dump — make sure it exists.
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$DB_USERNAME" -d postgres -c \
  "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='banking_os_app') THEN
     CREATE ROLE banking_os_app LOGIN PASSWORD '$(printf %s "$DB_APP_PASSWORD" | sed "s/'/''/g")'
       NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION; END IF; END \$\$;"

echo "[restore] database…"
docker compose exec -T db dropdb -U "$DB_USERNAME" --if-exists --force "$DB_DATABASE"
docker compose exec -T db createdb -U "$DB_USERNAME" "$DB_DATABASE"
docker compose exec -T db pg_restore -U "$DB_USERNAME" -d "$DB_DATABASE" --no-owner --exit-on-error < "$DUMP"
docker compose exec -T db psql -v ON_ERROR_STOP=1 -U "$DB_USERNAME" -d "$DB_DATABASE" -c \
  "GRANT USAGE ON SCHEMA public TO banking_os_app;
   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO banking_os_app;
   GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO banking_os_app;"

if [ -n "$UPLOADS" ]; then
  echo "[restore] uploads…"
  docker compose run --rm -T --no-deps -v "$(pwd)/$(dirname "$UPLOADS"):/in:ro" --entrypoint sh api -c \
    "find /app/uploads -mindepth 1 -delete && tar -xzf /in/$(basename "$UPLOADS") -C /app/uploads"
fi

echo "[restore] starting the app…"
docker compose up -d api web
echo "[restore] done — sign in and check a few balances against the backup date."
