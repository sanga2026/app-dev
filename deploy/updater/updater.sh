#!/bin/sh
# The updater container (on-premise installations only; docs/on-premise.md).
#
# The API cannot replace itself, so it writes a request into the shared
# updates folder and this loop carries it out with the Docker CLI:
#
#   /updates/request.json   {"type":"backup"} or
#                           {"type":"update","file":"banking-os-1.2.0.tar.gz","version":"1.2.0","sha256":"…"}
#   /updates/status.json    what is happening / what happened (read by the API)
#   /updates/heartbeat      touched every minute, so the System page knows this is running
#   /updates/packages/      verified packages (the API checks the signature first)
#
# An update always: backs up → loads the new images → copies the new
# compose file and scripts (never .env or Caddyfile) → restarts on the new
# version → waits for the API to answer. If it does not, it switches back to
# the old version and says so.
set -u
U=${UPDATES_DIR:-/updates}
HEALTH_TRIES=${HEALTH_TRIES:-60}   # × 5 s = 5 minutes for the API to come back
DEPLOY=${DEPLOY_DIR:?DEPLOY_DIR must be the deploy folder, mounted at the same path as on the server}
COMPOSE="docker compose --project-directory $DEPLOY -f $DEPLOY/docker-compose.yml"
SERVICES="db api web backup"
LOG=$U/last-run.log
mkdir -p "$U/packages"

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
json_get() { sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p" "$2" | head -n 1; }
esc() { printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | tr '\n' ' '; }

STARTED=""
status() { # state type version step message
  printf '{"state":"%s","type":"%s","version":"%s","step":"%s","message":"%s","startedAt":"%s","finishedAt":"%s","log":"%s"}\n' \
    "$1" "$2" "$3" "$4" "$(esc "$5")" "$STARTED" "$([ "$1" = RUNNING ] && echo "" || now)" \
    "$(esc "$(tail -n 25 "$LOG" 2>/dev/null)")" > "$U/status.json.part"
  mv "$U/status.json.part" "$U/status.json"
}

api_healthy() {
  i=0
  while [ $i -lt "$HEALTH_TRIES" ]; do
    if $COMPOSE exec -T api node -e "fetch('http://localhost:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      return 0
    fi
    i=$((i + 1)); sleep 5
  done
  return 1
}

run_backup() { # type version
  status RUNNING "$1" "$2" backup "Backing up the database and documents"
  echo "[$(now)] backup" >> "$LOG"
  $COMPOSE exec -T backup /bin/sh /scripts/backup-now.sh >> "$LOG" 2>&1
}

do_backup() {
  if run_backup backup ""; then
    status DONE backup "" done "Backup finished"
  else
    status FAILED backup "" backup "The backup did not finish. See the log."
  fi
}

do_update() { # request file
  FILE=$(json_get file "$1"); VERSION=$(json_get version "$1"); SHA=$(json_get sha256 "$1")
  PKG="$U/packages/$FILE"
  case "$FILE" in banking-os-*.tar.gz) ;; *) status FAILED update "$VERSION" check "Not an update file name"; return ;; esac
  if [ ! -f "$PKG" ] || [ "$(sha256sum "$PKG" | cut -d' ' -f1)" != "$SHA" ]; then
    status FAILED update "$VERSION" check "The update file changed after it was checked. Upload it again."; return
  fi

  run_backup update "$VERSION" || { status FAILED update "$VERSION" backup "The backup before the update did not finish, so nothing was changed."; return; }

  status RUNNING update "$VERSION" load "Unpacking the new version"
  WORK="$U/work"; rm -rf "$WORK"; mkdir -p "$WORK"
  if ! tar -xzf "$PKG" -C "$WORK" >> "$LOG" 2>&1; then status FAILED update "$VERSION" load "The update file could not be unpacked. Nothing was changed."; return; fi
  DIR=$(find "$WORK" -mindepth 1 -maxdepth 1 -type d | head -n 1)
  if ! docker load -i "$DIR/images.tar.gz" >> "$LOG" 2>&1; then status FAILED update "$VERSION" load "The new version could not be loaded. Nothing was changed."; rm -rf "$WORK"; return; fi

  status RUNNING update "$VERSION" files "Copying the new settings files"
  OLD=$(sed -n 's/^APP_VERSION=//p' "$DEPLOY/.env" | head -n 1)
  cp "$DEPLOY/docker-compose.yml" "$DEPLOY/docker-compose.yml.before-$VERSION" 2>/dev/null || true
  cp "$DIR/docker-compose.yml" "$DEPLOY/docker-compose.yml"
  # Copy + rename, never overwrite in place: this script and backup-loop.sh
  # are running, and a shell reads its script as it goes.
  for f in "$DIR"/scripts/*.sh "$DIR"/updater/*.sh; do
    [ -f "$f" ] || continue
    sub=$(basename "$(dirname "$f")")
    cp "$f" "$DEPLOY/$sub/.$(basename "$f").new" && mv "$DEPLOY/$sub/.$(basename "$f").new" "$DEPLOY/$sub/$(basename "$f")"
  done
  for f in DEPLOY.md MESSAGING.md .env.example; do [ -f "$DIR/$f" ] && cp "$DIR/$f" "$DEPLOY/$f"; done
  if grep -q '^APP_VERSION=' "$DEPLOY/.env"; then
    sed -i "s/^APP_VERSION=.*/APP_VERSION=$VERSION/" "$DEPLOY/.env"
  else
    printf '\nAPP_VERSION=%s\n' "$VERSION" >> "$DEPLOY/.env"
  fi

  status RUNNING update "$VERSION" start "Starting version $VERSION"
  echo "[$(now)] starting $VERSION (was ${OLD:-unknown})" >> "$LOG"
  $COMPOSE up -d --no-build $SERVICES >> "$LOG" 2>&1
  status RUNNING update "$VERSION" check "Waiting for the new version to answer"
  if api_healthy; then
    echo "[$(now)] $VERSION is running" >> "$LOG"
    status DONE update "$VERSION" done "Version $VERSION is installed"
  else
    echo "[$(now)] $VERSION did not start; going back to ${OLD:-the old version}" >> "$LOG"
    [ -f "$DEPLOY/docker-compose.yml.before-$VERSION" ] && cp "$DEPLOY/docker-compose.yml.before-$VERSION" "$DEPLOY/docker-compose.yml"
    sed -i "s/^APP_VERSION=.*/APP_VERSION=${OLD}/" "$DEPLOY/.env"
    $COMPOSE up -d --no-build $SERVICES >> "$LOG" 2>&1
    status FAILED update "$VERSION" rollback "Version $VERSION did not start, so the old version (${OLD:-unknown}) was started again. If the database was changed, restore the backup taken just before (DEPLOY.md, section 5) and send the support file to your provider."
  fi
  rm -rf "$WORK"
}

echo "[updater] watching $U (deploy folder $DEPLOY)"
[ -f "$U/status.json" ] || { STARTED=""; status IDLE "" "" "" ""; }
TICK=0
while true; do
  if [ $((TICK % 12)) -eq 0 ]; then touch "$U/heartbeat"; fi
  if [ -f "$U/request.json" ]; then
    mv "$U/request.json" "$U/request.running"
    STARTED=$(now); : > "$LOG"
    case "$(json_get type "$U/request.running")" in
      backup) do_backup ;;
      update) do_update "$U/request.running" ;;
      *) status FAILED unknown "" check "Unknown request" ;;
    esac
    rm -f "$U/request.running"
    [ -n "${UPDATER_ONCE:-}" ] && exit 0   # tests: one request, then stop
  fi
  TICK=$((TICK + 1))
  sleep 5
done
