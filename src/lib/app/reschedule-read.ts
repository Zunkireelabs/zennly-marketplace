import "server-only";
import { getSessionUser } from "@/lib/account/server";
import { limited } from "@/lib/booking/reschedule-bookx";
import { ok } from "@/lib/supabase/api";
import { appApiOn } from "@/lib/supabase/app-call";
import { refuse } from "./respond";

type Result = { ok: true; data: unknown } | { ok: false; status: number; code: string };

/** ZAPP-14 / ZAPP-15: who may read about moving a booking, the same for its times and its date strip. */
export async function rescheduleRead(name: string, read: (user: { id: string; email?: string }) => Promise<Result>) {
  if (!appApiOn()) return refuse("APP_API_OFF", 403);
  if (process.env.RESCHEDULE_ENABLED !== "on") return refuse("RESCHEDULE_OFF", 404);
  try {
    const user = await getSessionUser();
    if (!user) return refuse("SIGNED_OUT", 401);
    // The same allowance as the website's reschedule reads.
    if (limited(user.id, "read")) return refuse("RATE_LIMITED", 429);
    const result = await read(user);
    return result.ok ? ok(result.data) : refuse(result.code, result.status);
  } catch (error) {
    console.error(`[app-api] ${name} failed`, error);
    return refuse("UNAVAILABLE", 503);
  }
}
