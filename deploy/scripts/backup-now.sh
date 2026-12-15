#!/bin/sh
# One backup, right now: the whole database + every uploaded document.
# Runs inside the `backup` container (PG* variables come from compose):
#   docker compose exec backup /scripts/backup-now.sh
# Writes into /backups (= deploy/backups on the server, or BACKUP_DIR):
#   db-YYYYMMDD-HHMM.dump        pg_dump custom format (restore with restore.sh)
#   uploads-YYYYMMDD-HHMM.tar.gz KYC scans, ticket and chat attachments
set -eu

STAMP=$(date +%Y%m%d-%H%M)
DIR=/backups
mkdir -p "$DIR"

echo "[backup] database → $DIR/db-$STAMP.dump"
pg_dump --format=custom --compress=6 --no-owner --file="$DIR/db-$STAMP.dump.part"
mv "$DIR/db-$STAMP.dump.part" "$DIR/db-$STAMP.dump"

echo "[backup] uploads → $DIR/uploads-$STAMP.tar.gz"
tar -czf "$DIR/uploads-$STAMP.tar.gz.part" -C /uploads .
mv "$DIR/uploads-$STAMP.tar.gz.part" "$DIR/uploads-$STAMP.tar.gz"

# A backup that cannot be read is no backup: list its contents once.
pg_restore --list "$DIR/db-$STAMP.dump" > /dev/null
echo "[backup] verified: $(du -h "$DIR/db-$STAMP.dump" | cut -f1) database, $(du -h "$DIR/uploads-$STAMP.tar.gz" | cut -f1) uploads"

KEEP=${BACKUP_KEEP_DAYS:-30}
find "$DIR" -maxdepth 1 \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"$KEEP" -print -delete \
  | sed 's/^/[backup] removed old /'
