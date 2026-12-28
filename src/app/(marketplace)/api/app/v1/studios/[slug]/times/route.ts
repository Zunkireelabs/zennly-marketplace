import { NextResponse, type NextRequest } from "next/server";
import { refusePublicRead } from "@/lib/app/respond";
import { readDayTimes } from "@/lib/booking/free-times-server";
import { noStore, ok } from "@/lib/supabase/api";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

/** ZAPP-10: the free times of one day, for the app. Public studio data: no sign-in. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const refused = refusePublicRead(request.headers);
  if (refused) return refused;
  const { slug } = await params;
  const q = request.nextUrl.searchParams;
  try {
    const result = await readDayTimes({
      slug,
      branch: q.get("branch") ?? "",
      date: q.get("date") ?? "",
      services: q.getAll("service"),
      staff: q.getAll("staff"),
    });
    return result.ok ? ok(result.data) : fail(result.code, result.status);
  } catch (error) {
    console.error("[app-api] times failed", error);
    return fail("UNAVAILABLE", 503);
  }
}
