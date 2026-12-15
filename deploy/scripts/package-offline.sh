#!/bin/sh
# Builds one file a bank's own server can install from with no internet:
#   ./scripts/package-offline.sh 1.0.0
# → banking-os-1.0.0.tar.gz  (images + compose + Caddyfile + scripts + guides)
# At the bank:  tar -xzf banking-os-1.0.0.tar.gz && cd banking-os-1.0.0
#               docker load -i images.tar.gz
#               ./scripts/new-env.sh banking.bank.local   (first install only)
#               docker compose up -d --no-build
set -eu
cd "$(dirname "$0")/.."
VERSION=${1:?usage: package-offline.sh <version, e.g. 1.0.0>}
OUT="banking-os-$VERSION"

export APP_VERSION="$VERSION"
docker compose build
docker pull postgres:18-alpine

rm -rf "$OUT" && mkdir -p "$OUT/scripts"
docker save "banking-os-api:$VERSION" "banking-os-web:$VERSION" postgres:18-alpine \
  | gzip > "$OUT/images.tar.gz"
cp docker-compose.yml Caddyfile .env.example DEPLOY.md MESSAGING.md "$OUT/"
cp scripts/*.sh "$OUT/scripts/"
printf 'APP_VERSION=%s\n' "$VERSION" > "$OUT/VERSION"
tar -czf "$OUT.tar.gz" "$OUT"
rm -rf "$OUT"
sha256sum "$OUT.tar.gz" | tee "$OUT.tar.gz.sha256"
echo "Give the bank $OUT.tar.gz and its .sha256; set APP_VERSION=$VERSION in their .env."
