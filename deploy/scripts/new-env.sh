#!/bin/sh
# Creates deploy/.env from .env.example with fresh random secrets.
#   ./scripts/new-env.sh uat.yourcompany.in
# Then open .env and fill in mail, SMS and the platform owner's email.
set -eu
cd "$(dirname "$0")/.."
[ -e .env ] && { echo ".env already exists — not overwriting it." >&2; exit 1; }
SITE=${1:?usage: new-env.sh <site address, e.g. uat.yourcompany.in> [on-premise]}
MODE=cloud; PROFILES=
[ "${2:-}" = on-premise ] && { MODE=on-premise; PROFILES=on-premise; }

rand() { openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-"$1"; }

sed -e "s|^SITE_ADDRESS=.*|SITE_ADDRESS=$SITE|" \
    -e "s|^FRONTEND_URL=.*|FRONTEND_URL=https://$SITE|" \
    -e "s|^DB_PASSWORD=.*|DB_PASSWORD=$(rand 32)|" \
    -e "s|^DB_APP_PASSWORD=.*|DB_APP_PASSWORD=$(rand 32)|" \
    -e "s|^JWT_ACCESS_SECRET=.*|JWT_ACCESS_SECRET=$(rand 64)|" \
    -e "s|^JWT_REFRESH_SECRET=.*|JWT_REFRESH_SECRET=$(rand 64)|" \
    -e "s|^PLATFORM_OWNER_PASSWORD=.*|PLATFORM_OWNER_PASSWORD=$(rand 20)|" \
    -e "s|^DEPLOYMENT_MODE=.*|DEPLOYMENT_MODE=$MODE|" \
    -e "s|^COMPOSE_PROFILES=.*|COMPOSE_PROFILES=$PROFILES|" \
    -e "s|^DEPLOY_DIR=.*|DEPLOY_DIR=$(pwd)|" \
    .env.example > .env
chmod 600 .env
echo "Wrote deploy/.env for $SITE ($MODE) with new secrets."
[ "$MODE" = on-premise ] && echo "Office server: install the licence file from the System page after the first sign-in."
echo "Still to fill in: PLATFORM_OWNER_EMAIL, MAIL_*, MSG91_* (see MESSAGING.md)."
grep '^PLATFORM_OWNER_PASSWORD=' .env | sed 's/^/First sign-in → /'
