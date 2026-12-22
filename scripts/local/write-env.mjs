// ZMKT-149: writes the worktree's .env from what the two local databases report. Never prints a value.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const here = path.dirname(fileURLToPath(import.meta.url));
const bookx = process.env.BOOKX_DIR ?? path.join(homedir(), "Projects/bookX-wt/zennly-app-local");
const target = path.resolve(here, "../../.env");
const MARK = "# Written by scripts/local/write-env.mjs. Local addresses only; rewritten on every start.";

if (existsSync(target) && !readFileSync(target, "utf8").startsWith(MARK)) {
  console.error(".env exists and was not written by this script. Move it away first.");
  process.exit(1);
}

const status = (dir) =>
  parseEnv(execFileSync("supabase", ["status", "-o", "env", "--workdir", dir], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
const market = status(here);
const engine = status(bookx);
const fn = parseEnv(readFileSync(path.join(bookx, "supabase/functions/.env"), "utf8"));
const site = "http://localhost:3101";

const values = {
  DATABASE_URL: market.DB_URL,
  DIRECT_URL: market.DB_URL,
  NEXT_PUBLIC_SUPABASE_URL: market.API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: market.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: market.SERVICE_ROLE_KEY,
  NEXT_PUBLIC_SITE_URL: site,
  SITE_URL: site,
  BOOK_SPA_FUNCTIONS_URL: `${engine.API_URL}/functions/v1`,
  BOOK_SPA_MARKETPLACE_SECRET: fn.MARKETPLACE_BOOKING_SECRET,
  BOOK_SPA_SELF_SERVICE_SECRET: fn.MARKETPLACE_SELF_SERVICE_SECRET,
  NEXT_PUBLIC_BOOK_SPA_ENGINE_URL: engine.API_URL,
  NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY: engine.ANON_KEY,
  NEXT_PUBLIC_ENGINE_BOOKING: "on",
  RESEND_API_KEY: "",
  APP_API_ENABLED: "on",
  RESCHEDULE_ENABLED: "on",
};
const missing = Object.entries(values).filter(([k, v]) => k !== "RESEND_API_KEY" && (!v || v.startsWith("undefined"))).map(([k]) => k);
if (missing.length) {
  console.error(`The local databases did not report: ${missing.join(", ")}`);
  process.exit(1);
}
writeFileSync(target, `${MARK}\n${Object.entries(values).map(([k, v]) => `${k}=${v}`).join("\n")}\n`, { mode: 0o600 });
console.log(`Wrote .env (${Object.keys(values).length} settings).`);
