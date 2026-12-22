#!/usr/bin/env bash
# Deletes the two local databases of this setup and the .env written for them. Nothing else is touched.
. "$(dirname "$0")/common.sh"
stop_site
need_docker
for p in $MARKET_PROJECT $BOOKX_PROJECT; do supabase stop --project-id "$p" --no-backup >/dev/null && echo "Deleted $p."; done
if head -1 "$ROOT/.env" 2>/dev/null | grep -q '^# Written by scripts/local/write-env.mjs'; then rm "$ROOT/.env"; echo "Removed .env."; fi
