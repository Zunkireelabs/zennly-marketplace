import type { NextRequest } from "next/server";
import { rescheduleRead } from "@/lib/app/reschedule-read";
import { readRescheduleDays } from "@/lib/booking/reschedule-times-server";

/** ZAPP-15: the date strip for moving the signed-in customer's booking. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ number: string }> }) {
  return rescheduleRead("reschedule days", async (user) => {
    const q = request.nextUrl.searchParams;
    return readRescheduleDays(user, { studio: q.get("studio") ?? "", bookingNumber: (await params).number, staff: q.get("staff") });
  });
}
