import { NextResponse, type NextRequest } from "next/server";
import { sendLeadAlert } from "@/lib/lead-alert";
import { sendLeadThanks } from "@/lib/lead-thanks";
import { limited } from "@/lib/otp-store";
import { isSameOriginJson, noStore } from "@/lib/supabase/api";

/** Website form -> its EdgeX form. */
const EDGEX_FORMS: Record<string, string> = { trial: "try-for-free", demo: "book-a-call", contact: "contact-us" };

/**
 * A trial, demo or contact form: saved as a lead in EdgeX (from here, so the browser never sees the key) and emailed to
 * the team. Either one counts as received; with neither, the form falls back to the visitor's own email app.
 */
export async function POST(request: NextRequest) {
  const answer = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });
  if (!isSameOriginJson(request)) return answer("forbidden", 403);
  const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  if (limited(`ip-lead:${ip}`, 10, 10 * 60e3)) return answer("too-many", 429);
  const body = await request.text();
  if (body.length > 10000) return answer("too-large", 413);
  const [saved, alerted] = await Promise.all([save(body), sendLeadAlert(body), sendLeadThanks(body)]);
  if (!saved && !alerted) return answer("not-received", 503);
  return NextResponse.json({ ok: true }, { headers: noStore });
}

async function save(body: string): Promise<boolean> {
  const key = process.env.EDGEX_API_KEY;
  if (!key) {
    console.error("lead not sent to EdgeX: EDGEX_API_KEY is not set");
    return false;
  }
  try {
    const { form, ...lead } = JSON.parse(body);
    if (!Object.hasOwn(EDGEX_FORMS, form)) return false;
    const res = await fetch(`https://edgex.zunkireelabs.com/api/public/submit/zennly/${EDGEX_FORMS[form]}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(lead),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("EdgeX answered", res.status);
    return res.ok;
  } catch (e) {
    console.error("lead to EdgeX failed:", e instanceof Error ? e.message : e);
    return false;
  }
}
