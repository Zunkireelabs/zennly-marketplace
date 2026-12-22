import { NextResponse, type NextRequest } from "next/server";
import { readStripDays } from "@/lib/booking/free-times-server";
import { noStore, ok } from "@/lib/supabase/api";
import { appApiOn } from "@/lib/supabase/app-call";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

/** ZAPP-15: the date strip, for the app. The times route's input without `date`. Public studio data: no sign-in. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (!appApiOn()) return fail("APP_API_OFF", 403);
  const { slug } = await params;
  const q = request.nextUrl.searchParams;
  try {
    const result = await readStripDays({ slug, branch: q.get("branch") ?? "", services: q.getAll("service"), staff: q.getAll("staff") });
    return result.ok ? ok(result.data) : fail(result.code, result.status);
  } catch (error) {
    console.error("[app-api] days failed", error);
    return fail("UNAVAILABLE", 503);
  }
}
