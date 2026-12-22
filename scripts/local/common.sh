# Shared by start.sh, stop.sh and reset.sh. Source it, do not run it.
set -euo pipefail
LOCAL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$LOCAL_DIR/../.." && pwd)"
BOOKX_REPO="${BOOKX_REPO:-$HOME/Projects/bookX}"
export BOOKX_DIR="${BOOKX_DIR:-$HOME/Projects/bookX-wt/zennly-app-local}"
# The only two local projects these scripts may start, stop or delete.
BOOKX_PROJECT=zennly-app-bookx
MARKET_PROJECT=zennly-app-market
SITE_PORT=3101
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
export NEXT_TELEMETRY_DISABLED=1

node "$LOCAL_DIR/check-env.mjs"
unset PGHOST PGHOSTADDR PGPORT PGUSER PGPASSWORD PGDATABASE PGSERVICE DATABASE_URL DIRECT_URL

# The bookX copy gets new local settings, so it must never be the main checkout itself.
# -ef compares the folders themselves, so a link or another spelling of the same folder is caught too.
if [ "$BOOKX_DIR" -ef "$BOOKX_REPO" ]; then
  echo "BOOKX_DIR is the main bookX checkout ($BOOKX_REPO). Use a separate copy. Stopping."; exit 1
fi

docker info >/dev/null 2>&1 || { echo "OrbStack is not running. Open it, then run this again."; exit 1; }

stop_site() {
  local pid
  for pid in $(lsof -nP -t -iTCP:$SITE_PORT -sTCP:LISTEN || true); do
    # Only a site running from this folder.
    if [ "$(lsof -a -p "$pid" -d cwd -Fn | sed -n 's/^n//p')" = "$ROOT" ]; then kill "$pid"; echo "Stopped the website."; fi
  done
}
