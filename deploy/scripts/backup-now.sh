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

date -u +%Y-%m-%dT%H:%M:%SZ > "$DIR/.last-success"

# Second copy on the external disk (BACKUP_COPY_DIR). Only a disk that holds
# the marker file counts — otherwise an unplugged disk would silently write
# into the server's own folder.
COPY=/backup-copy
NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ)
if [ -d "$COPY" ] && [ -f "$COPY/BANKING-OS-BACKUP-DISK" ]; then
  if cp "$DIR/db-$STAMP.dump" "$COPY/db-$STAMP.dump.part" && mv "$COPY/db-$STAMP.dump.part" "$COPY/db-$STAMP.dump" \
     && cp "$DIR/uploads-$STAMP.tar.gz" "$COPY/uploads-$STAMP.tar.gz.part" && mv "$COPY/uploads-$STAMP.tar.gz.part" "$COPY/uploads-$STAMP.tar.gz"; then
    find "$COPY" -maxdepth 1 \( -name 'db-*.dump' -o -name 'uploads-*.tar.gz' \) -mtime +"${BACKUP_COPY_KEEP_DAYS:-60}" -delete
    echo "$NOW OK db-$STAMP.dump" > "$DIR/.last-copy"
    echo "[backup] copied to the backup disk"
  else
    rm -f "$COPY"/*.part
    echo "$NOW FAILED could not write to the backup disk (full or unplugged?)" > "$DIR/.last-copy"
    echo "[backup] WARNING: copy to the backup disk failed" >&2
  fi
else
  echo "$NOW NO_DISK no backup disk connected" > "$DIR/.last-copy"
fi
