#!/bin/sh
# The backup container's main loop: one backup a day at BACKUP_HOUR (local
# time, TZ), checked every 10 minutes so a restart never skips a day.
set -u
HOUR=$(printf '%02d' "${BACKUP_HOUR:-1}")
echo "[backup] daily backup at ${HOUR}:00 ${TZ:-UTC}, keeping ${BACKUP_KEEP_DAYS:-30} days"

while true; do
  TODAY=$(date +%Y%m%d)
  if [ "$(date +%H)" = "$HOUR" ] && ! ls /backups/db-"$TODAY"-*.dump > /dev/null 2>&1; then
    if /bin/sh /scripts/backup-now.sh; then
      date -Iseconds > /backups/.last-success
    else
      echo "[backup] FAILED — will retry in 10 minutes" >&2
    fi
  fi
  sleep 600
done
