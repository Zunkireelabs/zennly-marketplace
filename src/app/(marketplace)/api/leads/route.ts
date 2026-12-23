import { NextResponse, type NextRequest } from "next/server";
import { sendLeadAlert } from "@/lib/lead-alert";
import { limited } from "@/lib/otp-store";
import { isSameOriginJson, noStore } from "@/lib/supabase/api";

/**
 * A trial or demo form: saved in Book Spa (platform admin "New leads", with the same URL and secret as booking, so the
 * browser never sees a key) and emailed to the team. Either one counts as received; with neither, the demo form falls
 * back to the visitor's own email app.
 */
export async function POST(request: NextRequest) {
  const answer = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });
  if (!isSameOriginJson(request)) return answer("forbidden", 403);
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  if (limited(`ip-lead:${ip}`, 10, 10 * 60e3)) return answer("too-many", 429);
  const body = await request.text();
  if (body.length > 10000) return answer("too-large", 413);
  const [saved, alerted] = await Promise.all([save(body), sendLeadAlert(body)]);
  if (!saved && !alerted) return answer("not-received", 503);
  return NextResponse.json({ ok: true }, { headers: noStore });
}

async function save(body: string): Promise<boolean> {
  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_MARKETPLACE_SECRET;
  if (!functionsUrl || !secret) return false;
  try {
    const res = await fetch(`${functionsUrl}/website-lead`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("website-lead answered", res.status);
    return res.ok;
  } catch (e) {
    console.error("website-lead failed:", e instanceof Error ? e.message : e);
    return false;
  }
}
