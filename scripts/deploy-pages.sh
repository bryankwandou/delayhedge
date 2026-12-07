#!/usr/bin/env bash
# Builds the app and publishes app/dist to the gh-pages branch (GitHub Pages).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REMOTE="$(git -C "$ROOT" remote get-url origin)"
cd "$ROOT/app" && npm run build
TMP="$(mktemp -d)"
cp -r "$ROOT/app/dist/." "$TMP/"
touch "$TMP/.nojekyll"
cd "$TMP" && git init -q -b gh-pages && git add -A && git commit -qm "Deploy DelayHedge app" && git push -qf "$REMOTE" gh-pages
rm -rf "$TMP"
echo "published gh-pages"
