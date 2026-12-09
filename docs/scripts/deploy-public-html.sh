#!/usr/bin/env bash
# Copies the built docs site (docs/dist) into the warlockjs.dev web root.
# Run `pnpm build` in docs/ first (through heavy-run on the shared server).
# The web root keeps its cPanel files (.htaccess, php.ini, cgi-bin, .well-known).
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
target="${DOCS_WEB_ROOT:-/home/warlockjs/public_html}"

[ -f "$here/dist/index.html" ] || { echo "docs/dist is missing: run pnpm build first" >&2; exit 1; }

rsync -a --delete \
  --exclude='.htaccess' --exclude='php.ini' --exclude='.user.ini' \
  --exclude='cgi-bin' --exclude='.well-known' --exclude='.htaccess.bak' \
  "$here/dist/" "$target/"
echo "docs deployed to $target"
