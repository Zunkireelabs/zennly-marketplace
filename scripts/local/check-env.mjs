// ZMKT-149: refuses to continue unless every database and web address the website would use is on this Mac
// and no real email key is set. Reads the shell's variables and every .env* file in the worktree.
// Prints names and hosts only, never values.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LOCAL = new Set(["127.0.0.1", "localhost"]);
const SKIP = new Set(["node_modules", ".next", ".git", "public"]);
// Shell variables the website or its tools read. Other shell variables are not the app's business.
const APP = /^(DATABASE|DIRECT|TEST_DATABASE|PG|NEXT_PUBLIC_|SUPABASE_|BOOK_SPA_|BOOKING_|DEMO_LOGIN_URL$|SITE_URL$|RESEND_)/;
const ADDRESS_NAME = /(_URL|_URI|_ORIGIN|_TARGET|_HOST|HOSTADDR|^PGHOST|^DATABASE|^DIRECT)/;

const problems = [];
const seen = [];

function check(name, value, where) {
  if (value === undefined || value === "") return;
  if (name === "RESEND_API_KEY") return void problems.push(`${name} (${where}): must be empty, a real email key is set`);
  if (!value.includes("://") && !ADDRESS_NAME.test(name)) return;
  if (value.includes("$")) return void problems.push(`${name} (${where}): refers to another variable, write the address out`);
  let host;
  let override = false;
  if (value.includes("://")) {
    try {
      const url = new URL(value);
      host = url.hostname;
      override = url.searchParams.has("host") || url.searchParams.has("hostaddr");
    } catch {
      return void problems.push(`${name} (${where}): not a readable address`);
    }
  } else host = value;
  if (override) return void problems.push(`${name} (${where}): overrides the host in its query`);
  if (!LOCAL.has(host)) return void problems.push(`${name} (${where}): host ${host} is not this Mac`);
  seen.push(`${name} (${where}): ${host}`);
}

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) walk(full);
    } else if (entry.name.startsWith(".env") && statSync(full).isFile()) {
      const where = path.relative(root, full);
      for (const [name, value] of Object.entries(parseEnv(readFileSync(full, "utf8")))) check(name, value.trim(), where);
    }
  }
}

for (const [name, value] of Object.entries(process.env)) if (APP.test(name)) check(name, value?.trim(), "shell");
walk(root);

for (const line of seen) console.log(`ok   ${line}`);
if (problems.length) {
  for (const line of problems) console.error(`STOP ${line}`);
  console.error("Safety check failed: nothing was run.");
  process.exit(1);
}
console.log(`Safety check passed: ${seen.length} address setting(s), all on this Mac; no email key.`);
