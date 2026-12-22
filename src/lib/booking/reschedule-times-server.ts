/**
 * ZAPP-14: the free times for moving one booking, for the app: what the website's Reschedule page works out in the browser
 * (reschedule-flow.tsx + useVisitTimes), for one day. Unlike the page, a read the times depend on that fails is an error, never an empty day.
 */
import "server-only";
import { bookedRows, bookedTotal, findVisit, rescheduleInfoOf, startsOf } from "@/lib/account/reschedule";
import { lookupOne } from "@/lib/account/studio-lookup-fetch";
import { verifiedEmails } from "@/lib/account/verified-emails";
import { getProvider } from "@/lib/providers-data";
import { ANY_STAFF, datesBetween, lastBookableDay } from "./booking-route";
import { getNepalToday } from "./engine-availability";
import { fetchEngineStaffByService } from "./engine-data";
import { isEngineActive } from "./engine-flag";
import type { DayTimes } from "./free-times-server";
import { readWindow, visitDay } from "./free-times";
import { applyLive, loadLiveServices } from "./load-provider";
import { readReschedule } from "./reschedule-bookx";
import type { RescheduleRequest } from "./reschedule-contract";
import { createRescheduleReader } from "./reschedule-reader";

export type RescheduleTimesQuery = { studio: string; bookingNumber: string; date: string; staff: string | null };

/** `code` is what the website says for the same booking; status 200 = a plain refusal, as POST /api/booking/reschedule answers. */
export type RescheduleTimesResult = { ok: true; data: DayTimes } | { ok: false; status: 200 | 400 | 503; code: string };

const refuse = (code: string) => ({ ok: false, status: 200, code }) as const;
const invalid = { ok: false, status: 400, code: "INVALID_REQUEST" } as const;
const unavailable = { ok: false, status: 503, code: "UNAVAILABLE" } as const;
/** A read's refusals that say nothing about the booking: for the app they are a failed read. */
const NOT_A_REASON = new Set(["UNAVAILABLE", "RETRY", "BAD_INPUT"]);

export async function readRescheduleTimes(
  user: { id: string; email?: string },
  { studio, bookingNumber, date, staff }: RescheduleTimesQuery
): Promise<RescheduleTimesResult> {
  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_SELF_SERVICE_SECRET;
  const lookupSecret = process.env.BOOK_SPA_MARKETPLACE_SECRET;
  if (!functionsUrl || !secret || !lookupSecret) return unavailable;
  if (!studio || !bookingNumber || !date) return invalid;

  const provider = await getProvider(studio);
  if (!provider || !isEngineActive(provider.engineProviderId)) return refuse("BOOKING_NOT_FOUND");
  const orgSlug = provider.engineProviderId!;

  // Only our verified emails name the customer. A lookup that failed could be the one holding the booking.
  const emails = await verifiedEmails(user.id, user.email);
  let at: ReturnType<typeof findVisit> = null;
  let unread = false;
  for (const email of emails) {
    const look = await lookupOne(orgSlug, email, functionsUrl, lookupSecret);
    unread ||= !look.reachable;
    at = findVisit(look, studio, bookingNumber, new Date());
    if (at) break;
  }
  if (!at) return unread ? unavailable : refuse("BOOKING_NOT_FOUND");

  // The page's own limits.
  if (!at.upcoming) return refuse("NOT_UPCOMING");
  const info = rescheduleInfoOf(at.visit);
  const booked = bookedRows(at.visit);
  if (!info.allowed || info.branchId === null || startsOf(at.visit) === undefined || bookedTotal(booked) === null)
    return refuse(info.reason ?? "BOOKING_NOT_FOUND"); // no reason sent: the page's plain "can't be rescheduled online"
  const branchId = info.branchId;

  const live = await loadLiveServices(provider);
  if (!live?.seed) return unavailable;
  applyLive(provider, live);
  const { org, branches } = live.seed;
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return unavailable;

  const minDate = getNepalToday();
  const maxDate = lastBookableDay(minDate, branch.advanceBookingDays ?? 30);
  if (!datesBetween(minDate, maxDate).includes(date)) return invalid;

  const staffOn = org.showStaffSelection;
  const ids = booked.map((r) => r.serviceId);
  const lists = await fetchEngineStaffByService(orgSlug, branchId, ids, !staffOn);
  if (ids.some((id) => !lists[id])) return unavailable;

  // Choosing who is for one service in mode "full" only; otherwise everyone stays as booked. None sent = as booked.
  const canChoose = info.mode === "full" && booked.length === 1 && staffOn;
  const asked = canChoose && staff ? (staff === ANY_STAFF ? null : staff) : undefined;
  if (asked && !lists[ids[0]]!.some((t) => t.id === asked)) return invalid;
  const rows = booked.map((r) => ({ serviceId: r.serviceId, minutes: r.minutes, personId: asked === undefined ? r.personId : asked }));

  // The page's own reader, answered here instead of over HTTP, so the rows are asked for and read the same way.
  let reason: string | undefined;
  const reader = createRescheduleReader(studio, bookingNumber, async (_path, init) => {
    const body = JSON.parse(String(init?.body)) as Exclude<RescheduleRequest, { action: "move" }>;
    const out = await readReschedule({ functionsUrl, secret }, orgSlug, emails, body);
    const code = out.body.code;
    if (typeof code === "string" && !NOT_A_REASON.has(code)) reason = code;
    return Response.json(out.body, { status: out.status });
  });
  const failed = () => (reason ? refuse(reason) : unavailable);

  const picked = rows.map((r) => ({ id: r.serviceId, minutes: r.minutes }));
  const data = await readWindow(reader, orgSlug, branchId, date, date, picked, staffOn);
  if (!data) return failed();
  const { day, tip } = await visitDay(reader, orgSlug, branchId, date, rows, lists, data, org.enableRooms, branch.onlineBookingCapacity ?? null);
  // open_times unanswered: our times stand, as on the page (they come from reads that worked, and a move is checked again).
  // Refused with a reason: that is an answer about the booking.
  if (reason) return refuse(reason);

  return {
    ok: true,
    data: {
      date,
      minDate,
      maxDate,
      closed: day.isClosed,
      closedReason: day.closedReason,
      times: day.slots.filter((s) => s.isAvailable).map((s) => s.time24),
      // A tip that switches someone to "Any" is a change of professional: only mode "full" may offer it.
      smartTip: info.mode === "full" || tip?.switched.length === 0 ? tip : null,
    },
  };
}
