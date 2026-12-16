#!/bin/sh
# Builds one file a bank's own server can install from with no internet:
#   RELEASE_SIGNING_KEY=../../release-keys/release-private.pem \
#     ./scripts/package-offline.sh 1.0.0
# → banking-os-1.0.0.tar.gz      images + compose + Caddyfile + scripts + guides
#   banking-os-1.0.0.tar.gz.sig  signature (the System page refuses a package
#                                without a genuine one)
#   banking-os-1.0.0.feed.json   the entry for the online update feed
# First install at the bank (docs/on-premise.md):
#               tar -xzf banking-os-1.0.0.tar.gz && cd banking-os-1.0.0
#               docker load -i images.tar.gz
#               ./scripts/new-env.sh banking.bank.local on-premise
#               docker compose up -d --no-build
# Later versions: bank admin → System → Updates → upload the .tar.gz + .sig.
set -eu
cd "$(dirname "$0")/.."
VERSION=${1:?usage: package-offline.sh <version, e.g. 1.0.0>}
OUT="banking-os-$VERSION"

export APP_VERSION="$VERSION"
docker compose build
docker pull postgres:18-alpine
docker pull docker:27-cli

rm -rf "$OUT" && mkdir -p "$OUT/scripts" "$OUT/updater"
docker save "banking-os-api:$VERSION" "banking-os-web:$VERSION" postgres:18-alpine docker:27-cli \
  | gzip > "$OUT/images.tar.gz"
cp docker-compose.yml Caddyfile .env.example DEPLOY.md MESSAGING.md "$OUT/"
cp scripts/*.sh "$OUT/scripts/"
cp updater/*.sh "$OUT/updater/"
printf 'APP_VERSION=%s\n' "$VERSION" > "$OUT/VERSION"
tar -czf "$OUT.tar.gz" "$OUT"
rm -rf "$OUT"
sha256sum "$OUT.tar.gz" | tee "$OUT.tar.gz.sha256"
if [ -n "${RELEASE_SIGNING_KEY:-}" ]; then
  node tools/release-keys.mjs sign "$RELEASE_SIGNING_KEY" "$OUT.tar.gz" > "$OUT.feed.json"
  echo "Signed: $OUT.tar.gz.sig (feed entry in $OUT.feed.json)"
else
  echo "NOT signed: set RELEASE_SIGNING_KEY to the release private key. Office servers refuse unsigned packages." >&2
fi
echo "Give the bank $OUT.tar.gz and $OUT.tar.gz.sig."
