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
import { stripDays, takenTimes, type DayTimes, type StripDay } from "./free-times-server";
import { readWindow, visitDay, visitInput, visitSegments } from "./free-times";
import { applyLive, loadLiveServices } from "./load-provider";
import { readReschedule } from "./reschedule-bookx";
import type { RescheduleRequest } from "./reschedule-contract";
import { createRescheduleReader } from "./reschedule-reader";

export type RescheduleTimesQuery = { studio: string; bookingNumber: string; date: string; staff: string | null };

/** `code` is what the website says for the same booking; status 200 = a plain refusal, as POST /api/booking/reschedule answers. */
type Failure = { ok: false; status: 200 | 400 | 503; code: string };
export type RescheduleTimesResult = { ok: true; data: DayTimes } | Failure;
export type RescheduleDaysResult = { ok: true; data: { days: StripDay[] } } | Failure;

const refuse = (code: string) => ({ ok: false, status: 200, code }) as const;
const invalid = { ok: false, status: 400, code: "INVALID_REQUEST" } as const;
const unavailable = { ok: false, status: 503, code: "UNAVAILABLE" } as const;
/** A read's refusals that say nothing about the booking: for the app they are a failed read. */
const NOT_A_REASON = new Set(["UNAVAILABLE", "RETRY", "BAD_INPUT"]);

type User = { id: string; email?: string };

/** Checks the booking and reads what its days are worked out from: one day, or (date null) the whole booking window. */
async function readMove(user: User, { studio, bookingNumber, staff }: Omit<RescheduleTimesQuery, "date">, date: string | null) {
  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_SELF_SERVICE_SECRET;
  const lookupSecret = process.env.BOOK_SPA_MARKETPLACE_SECRET;
  if (!functionsUrl || !secret || !lookupSecret) return unavailable;
  if (!studio || !bookingNumber || date === "") return invalid;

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
  if (date !== null && !datesBetween(minDate, maxDate).includes(date)) return invalid;
  const [start, end] = date === null ? [minDate, maxDate] : [date, date];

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
  const data = await readWindow(reader, orgSlug, branchId, start, end, picked, staffOn);
  if (!data) return failed();
  return {
    ok: true,
    minDate,
    maxDate,
    orgSlug,
    branchId,
    enableRooms: org.enableRooms,
    capacity: branch.onlineBookingCapacity ?? null,
    mode: info.mode,
    rows,
    lists,
    data,
    reader,
    /** A refusal bookX has given since the reads. */
    refusal: () => (reason ? refuse(reason) : null),
  } as const;
}

export async function readRescheduleTimes(user: User, { date, ...query }: RescheduleTimesQuery): Promise<RescheduleTimesResult> {
  const read = await readMove(user, query, date);
  if (!read.ok) return read;
  const { minDate, maxDate, orgSlug, branchId, enableRooms, capacity, mode, rows, lists, data, reader } = read;
  const { day, tip } = await visitDay(reader, orgSlug, branchId, date, rows, lists, data, enableRooms, capacity);
  // open_times unanswered: our times stand, as on the page (they come from reads that worked, and a move is checked again).
  // Refused with a reason: that is an answer about the booking.
  const refused = read.refusal();
  if (refused) return refused;

  return {
    ok: true,
    data: {
      date,
      minDate,
      maxDate,
      closed: day.isClosed,
      closedReason: day.closedReason,
      times: day.slots.filter((s) => s.isAvailable).map((s) => s.time24),
      taken: takenTimes(day),
      // A tip that switches someone to "Any" is a change of professional: only mode "full" may offer it.
      smartTip: mode === "full" || tip?.switched.length === 0 ? tip : null,
    },
  };
}

/** ZAPP-15: the Reschedule page's date strip. */
export async function readRescheduleDays(user: User, query: Omit<RescheduleTimesQuery, "date">): Promise<RescheduleDaysResult> {
  const read = await readMove(user, query, null);
  if (!read.ok) return read;
  const { minDate, maxDate, enableRooms, capacity, mode, rows, lists, data } = read;
  const days = stripDays(
    visitInput(data, enableRooms, capacity),
    datesBetween(minDate, maxDate),
    visitSegments(rows, lists, data),
    // The same tips the page counts when it marks a day.
    (tip) => mode === "full" || tip.switched.length === 0
  );
  return { ok: true, data: { days } };
}
