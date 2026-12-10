#!/usr/bin/env bash
# Update the app from a new zip WITHOUT touching saved shows, pictures, history or accounts.
# The zip holds no games/, data/ or public/uploads/, so nothing needs excluding.
# Run it from the folder that holds the zip and the app folder. Edit the three names below.
set -Eeuo pipefail
ZIP="${1:-meowney-money-v2_0_20.zip}"
APP="meowney-money"           # the running app folder (with your compose.yaml)
BACKUPS="$HOME/backups/meowney-money"
STAGE="update-staging"

test -f "$ZIP" || { echo "ERROR: ZIP not found: $ZIP"; exit 1; }
test -f "$APP/compose.yaml" || { echo "ERROR: $APP/compose.yaml missing"; exit 1; }
test ! -e "$STAGE" || { echo "ERROR: $STAGE already exists"; exit 1; }

echo "=== BACK UP ==="
mkdir -p "$BACKUPS"
tar -czf "$BACKUPS/before-$(basename "$ZIP" .zip)-$(date +%Y%m%d-%H%M%S).tar.gz" "$APP"

echo "=== UNPACK ==="
mkdir "$STAGE"
unzip -q "$ZIP" -d "$STAGE"
test -f "$STAGE/$APP/package.json" || { echo "ERROR: unexpected zip layout"; exit 1; }

echo "=== COPY CODE (no --delete, your data is never in the zip) ==="
sudo rsync -a "$STAGE/$APP/" "$APP/"
rm -rf "$STAGE"

echo "=== BUILD AND RESTART ==="
cd "$APP"
sudo docker compose up -d --build
echo "=== DONE ==="
