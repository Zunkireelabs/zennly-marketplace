#!/usr/bin/env bash
# Stops the website and both local databases. The data is kept.
. "$(dirname "$0")/common.sh"
stop_site
need_docker
for p in $MARKET_PROJECT $BOOKX_PROJECT; do supabase stop --project-id "$p" >/dev/null && echo "Stopped $p (data kept)."; done
