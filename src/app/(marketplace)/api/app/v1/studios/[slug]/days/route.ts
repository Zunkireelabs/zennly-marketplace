import { NextResponse, type NextRequest } from "next/server";
import { refusePublicRead } from "@/lib/app/respond";
import { readStripDays } from "@/lib/booking/free-times-server";
import { noStore, ok } from "@/lib/supabase/api";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

/** ZAPP-15: the date strip, for the app. The times route's input without `date`. Public studio data: no sign-in. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const refused = refusePublicRead(request.headers);
  if (refused) return refused;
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
