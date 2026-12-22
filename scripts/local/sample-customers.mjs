// ZMKT-149: the two made-up customers as website accounts, so the same people exist on both sides. Safe to re-run.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const env = parseEnv(readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.env"), "utf8"));
const url = new URL(env.NEXT_PUBLIC_SUPABASE_URL);
if (url.hostname !== "127.0.0.1") throw new Error("Sample customers are only created on this Mac.");

for (const email of ["asha@sample.test", "bikram@sample.test"]) {
  const res = await fetch(new URL("/auth/v1/admin/users", url), {
    method: "POST",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!res.ok && res.status !== 422) throw new Error(`Could not create ${email}: HTTP ${res.status}`);
}
console.log("Sample customers ready.");
