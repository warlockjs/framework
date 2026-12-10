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

# A green build says nothing about what the host will actually serve: the 1 MiB
# response limit and the ModSecurity SQL-leakage rule both answer with an error
# for pages that built perfectly. Crawl what is live and say so loudly.
node "$here/scripts/check-live-pages.mjs" "${DOCS_SITE_URL:-https://warlockjs.dev}"
