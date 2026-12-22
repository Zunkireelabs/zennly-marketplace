import type { NextRequest } from "next/server";
import { rescheduleRead } from "@/lib/app/reschedule-read";
import { readRescheduleTimes } from "@/lib/booking/reschedule-times-server";

/** ZAPP-14: the free times of one day for moving the signed-in customer's booking. The move itself is POST /api/booking/reschedule. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  return rescheduleRead("reschedule times", async (user) => {
    const q = request.nextUrl.searchParams;
    return readRescheduleTimes(user, {
      studio: q.get("studio") ?? "",
      bookingNumber: (await params).number,
      date: q.get("date") ?? "",
      staff: q.get("staff"),
    });
  });
}
