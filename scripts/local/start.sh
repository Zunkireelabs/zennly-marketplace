#!/usr/bin/env bash
# Starts both local databases (building them the first time) and the website on http://localhost:3101.
. "$(dirname "$0")/common.sh"
need_docker
mkdir -p "$LOCAL_DIR/.run"

# Runs a command quietly: its output holds keys, so it is only shown (with keys cut out) if it fails.
quiet() {
  local log="$LOCAL_DIR/.run/last.log"
  if ! "$@" >"$log" 2>&1; then grep -viE 'key|secret|password|eyJ' "$log" | tail -30; echo "FAILED: $*"; exit 1; fi
}

if [ ! -d "$BOOKX_DIR" ]; then
  git -C "$BOOKX_REPO" fetch -q origin main
  git -C "$BOOKX_REPO" worktree add --detach "$BOOKX_DIR" origin/main
fi

# Give the bookX copy its own name and ports, so it can never take over the other local bookX database.
CFG="$BOOKX_DIR/supabase/config.toml"
sed -i '' -E \
  -e "s/^project_id = .*/project_id = \"$BOOKX_PROJECT\"/" \
  -e 's/^(port|shadow_port) = 5432([0-9])$/\1 = 5842\2/' \
  -e 's/^inspector_port = 8083$/inspector_port = 58483/' \
  -e '/^\[analytics\]/,/^\[/ s/^enabled = true/enabled = false/' "$CFG"
port_of() { awk -v s="[$1]" '/^\[/{in_s=($0==s)} in_s && /^port = /{print $3}' "$CFG"; }
grep -qx "project_id = \"$BOOKX_PROJECT\"" "$CFG" && [ "$(port_of api)" = 58421 ] && [ "$(port_of db)" = 58422 ] &&
  ! grep -qE '^(port|shadow_port) = 5432' "$CFG" ||
  { echo "bookX local settings were not changed as expected ($CFG). Stopping."; exit 1; }

# Made-up secrets the website and the local bookX functions share. Created once.
FN_ENV="$BOOKX_DIR/supabase/functions/.env"
if [ ! -f "$FN_ENV" ]; then
  book="local-$(openssl rand -hex 24)"
  self="local-$(openssl rand -hex 24)"
  printf 'MARKETPLACE_BOOKING_SECRET=%s\nMARKETPLACE_LOOKUP_SECRET=%s\nMARKETPLACE_SELF_SERVICE_SECRET=%s\n' "$book" "$book" "$self" >"$FN_ENV"
fi

echo "Starting bookX database..."
(cd "$BOOKX_DIR" && quiet supabase start -x realtime,studio,postgres-meta,imgproxy,logflare,vector,supavisor)

bx() { PGPASSWORD=postgres psql -h 127.0.0.1 -p 58422 -U postgres -d postgres "$@"; }
if [ -z "$(bx -Atc "select to_regclass('public.schema_migrations')")" ]; then
  echo "Building bookX database (first time)..."
  (cd "$BOOKX_DIR" && PGHOST=127.0.0.1 PGPORT=58422 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres quiet scripts/ci/db-up.sh)
  quiet bx -v ON_ERROR_STOP=1 -f "$BOOKX_DIR/supabase/tests/fixtures/qc-tenants.sql"
  quiet bx -v ON_ERROR_STOP=1 -f "$LOCAL_DIR/sample-data.sql"
  quiet bx -c "notify pgrst, 'reload schema'"
fi
[ "$(bx -Atc "select count(*) from organizations where slug in ('nuad-thai-spa','samis')")" = 2 ] ||
  { echo "bookX database is half built. Run scripts/local/reset.sh, then start again."; exit 1; }

echo "Starting marketplace database..."
quiet supabase start --workdir "$LOCAL_DIR"

node "$LOCAL_DIR/write-env.mjs"
node "$LOCAL_DIR/check-env.mjs"

cd "$ROOT"
[ -d node_modules/next ] || { echo "Installing packages (first time)..."; quiet npm ci; }
echo "Updating marketplace database..."
quiet npx prisma generate
quiet npx prisma migrate deploy
quiet npx prisma db seed
node "$LOCAL_DIR/sample-customers.mjs"

# ZAPP-9: after a first build, a function's first start downloads its library, which can outlast the site's time
# limit. Call each one the site uses until it answers. No secret is sent, so it is refused and nothing is written.
echo "Waking the bookX functions..."
deadline=$((SECONDS + 180))
for f in customer-lookup create-booking create-visit cancel-booking reschedule update-customer-email; do
  until [ "$(curl -s -o /dev/null -m 30 -w '%{http_code}' -X POST "http://127.0.0.1:58421/functions/v1/marketplace-$f")" = 401 ]; do
    [ $SECONDS -lt $deadline ] ||
      { echo "bookX function marketplace-$f did not answer in 3 minutes. It needs the internet on its first run; then start again."; exit 1; }
    sleep 2
  done
done

echo
echo "Website:  http://localhost:$SITE_PORT"
echo "Sign-in emails (codes): http://127.0.0.1:57424"
echo "Press Ctrl-C to stop the website. scripts/local/stop.sh stops everything."
exec npm run dev -- -p $SITE_PORT -H localhost
