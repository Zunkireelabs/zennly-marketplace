import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/account/server";
import { limited } from "@/lib/booking/reschedule-bookx";
import { readRescheduleTimes } from "@/lib/booking/reschedule-times-server";
import { noStore, ok } from "@/lib/supabase/api";
import { appApiOn } from "@/lib/supabase/app-call";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

/** ZAPP-14: the free times of one day for moving the signed-in customer's booking. The move itself is POST /api/booking/reschedule. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  if (!appApiOn()) return fail("APP_API_OFF", 403);
  if (process.env.RESCHEDULE_ENABLED !== "on") return fail("RESCHEDULE_OFF", 404);
  try {
    const user = await getSessionUser();
    if (!user) return fail("SIGNED_OUT", 401);
    // The same allowance as the website's reschedule reads.
    if (limited(user.id, "read")) return fail("RATE_LIMITED", 429);
    const { number } = await params;
    const q = request.nextUrl.searchParams;
    const result = await readRescheduleTimes(user, {
      studio: q.get("studio") ?? "",
      bookingNumber: number,
      date: q.get("date") ?? "",
      staff: q.get("staff"),
    });
    return result.ok ? ok(result.data) : fail(result.code, result.status);
  } catch (error) {
    console.error("[app-api] reschedule times failed", error);
    return fail("UNAVAILABLE", 503);
  }
}
