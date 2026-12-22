import { NextResponse, type NextRequest } from "next/server";
import { readDayTimes } from "@/lib/booking/free-times-server";
import { noStore, ok } from "@/lib/supabase/api";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

/** ZAPP-10: the free times of one day, for the app. Public studio data: no sign-in. Off unless APP_API_ENABLED is "on". */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (process.env.APP_API_ENABLED !== "on") return fail("APP_API_OFF", 403);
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
