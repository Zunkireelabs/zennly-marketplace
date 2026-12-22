/**
 * How a day's free times are read and worked out, shared by the booking pages (flow.tsx, visit-times.ts) and the
 * app's times route (free-times-server.ts), so there is one copy of the rules (ZAPP-10). No "use client": the server calls it.
 */
import type { StaffChoice } from "./booking-route";
import { computeSoloSlots, findSmartTip, timeToMinutes, type Segment, type SmartTip, type SoloDay, type TherapistFilter } from "./engine-availability";
import {
  fetchEngineAvailabilityWindow,
  fetchEngineBranchHours,
  fetchEngineClosedRanges,
  fetchEngineGenderHeadcount,
  fetchEngineOpenAnyTimes,
  fetchEngineTherapistWindow,
  type AvailabilityReader,
  type EngineTherapist,
} from "./engine-data";

type SoloParams = Parameters<typeof computeSoloSlots>[0];

/** One service: who the times are for. null = the staff headcount decides; undefined = the named person can't do it. */
export function soloStaffFilter(choice: StaffChoice, eligibleIds: string[]): TherapistFilter | undefined {
  if (eligibleIds.length === 0) return null;
  if (choice.kind === "kept") return { therapistId: choice.staffId, eligibleIds };
  if (choice.kind === "not-eligible") return undefined; // nothing to compute: the customer must choose again
  return { therapistId: null, eligibleIds };
}

/** One service: what computeSoloSlots is given, besides the dates. */
export function soloInput(
  read: {
    rooms: SoloParams["rooms"];
    bookings: SoloParams["bookings"];
    therapistWindow: SoloParams["therapistWindowRows"];
    closedRanges: SoloParams["closedRanges"];
    hours: SoloParams["hours"];
    noStaffStarts: SoloParams["noStaffStarts"];
  },
  choice: {
    staffFilter: TherapistFilter;
    totalMinutes: number;
    enableRooms: boolean;
    genderCounts: { male: number; female: number };
    onlineCapacity: number | null;
  }
): Omit<SoloParams, "dates" | "segments"> {
  const { staffFilter } = choice;
  return {
    rooms: read.rooms,
    bookings: read.bookings,
    therapistWindowRows: staffFilter ? read.therapistWindow : null,
    therapistWindowError: Boolean(staffFilter) && read.therapistWindow === null,
    therapistFilter: staffFilter,
    durationMinutes: choice.totalMinutes || 60,
    genderPreference: "no-preference",
    enableRooms: choice.enableRooms,
    therapistCounts: choice.genderCounts,
    closedRanges: read.closedRanges,
    hours: read.hours,
    onlineCapacity: choice.onlineCapacity,
    noStaffStarts: read.noStaffStarts,
  };
}

/** The booking pages' busy-time reads: bookX's public ones. Wrapped, so each is looked up when it is called. */
export const publicReader: AvailabilityReader = {
  therapistWindow: (...a) => fetchEngineTherapistWindow(...a),
  branchWindow: (...a) => fetchEngineAvailabilityWindow(...a),
  openTimes: (...a) => fetchEngineOpenAnyTimes(...a),
};

/** null = a read failed: no times are offered. */
export async function readWindow(reader: AvailabilityReader, orgSlug: string, branchId: string, start: string, end: string, services: { id: string; minutes: number }[], staffOn: boolean) {
  const [windows, closedRanges, hours, busy, headcounts] = await Promise.all([
    // Once per service: bookX's "no_staff" starts depend on the service and its duration.
    Promise.all(services.map((s) => reader.branchWindow(branchId, start, end, { serviceId: s.id, durationMinutes: s.minutes }))),
    fetchEngineClosedRanges(branchId, start, end),
    fetchEngineBranchHours(branchId),
    reader.therapistWindow(orgSlug, branchId, start, end),
    // A16: the gender headcount only matters where the customer can't choose.
    staffOn ? null : Promise.all(services.map((s) => fetchEngineGenderHeadcount(orgSlug, branchId, s.id))),
  ]);
  if (!closedRanges || !hours || !busy || windows.some((w) => !w) || headcounts?.some((c) => !c)) return null;
  return {
    rooms: windows[0]!.rooms,
    bookings: windows[0]!.bookings,
    closedRanges,
    hours,
    busy,
    noStaff: Object.fromEntries(services.map((s, i) => [s.id, windows[i]!.noStaffStarts])),
    genderCounts: headcounts && Object.fromEntries(services.map((s, i) => [s.id, headcounts[i]!])),
  };
}

export type VisitRead = NonNullable<Awaited<ReturnType<typeof readWindow>>>;

/** Several services: one segment per row, in pick order. */
export function visitSegments(
  rows: readonly { serviceId: string; minutes: number; personId: string | null }[],
  lists: Record<string, EngineTherapist[] | null>,
  data: VisitRead
): Segment[] {
  return rows.map((r) => ({
    durationMinutes: r.minutes,
    therapistId: r.personId,
    eligibleIds: lists[r.serviceId]!.map((t) => t.id),
    noStaffStarts: data.noStaff[r.serviceId],
    genderCounts: data.genderCounts?.[r.serviceId],
  }));
}

/** Several services: what computeSoloSlots is given, besides the dates and segments. */
export function visitInput(data: VisitRead, enableRooms: boolean, onlineCapacity: number | null): Omit<SoloParams, "dates" | "segments"> {
  return {
    rooms: data.rooms,
    bookings: data.bookings,
    therapistWindowRows: data.busy,
    therapistWindowError: false,
    therapistFilter: null,
    durationMinutes: 0, // not used with segments
    genderPreference: "no-preference",
    enableRooms,
    therapistCounts: { male: 0, female: 0 },
    closedRanges: data.closedRanges,
    hours: data.hours,
    onlineCapacity,
  };
}

/**
 * ZMKT-87 (B14): what to ask bookX about one day, or null when there is nothing to ask: every row is named,
 * or we offer no start that day, not even in a Smart tip (`tipped`). An answer only counts for the question
 * it was asked (date, rows, refresh).
 */
export function openTimesKey(
  orgSlug: string,
  branchId: string,
  day: SoloDay | undefined,
  rows: readonly { serviceId: string; personId: string | null }[],
  tick: number,
  tipped = false
): string | null {
  if (!day || !(tipped || day.slots.some((s) => s.isAvailable)) || rows.every((r) => r.personId !== null)) return null;
  // Our starts run every 30 minutes from opening, so they are on :15 or :45 only when the branch opens then.
  const step = day.slots.some((s) => timeToMinutes(s.time24) % 30 !== 0) ? 15 : 30;
  return JSON.stringify([orgSlug, branchId, day.date, rows.map((r) => ({ serviceId: r.serviceId, therapistId: r.personId })), step, tick]);
}

/** A start on `date` stays free only if bookX lists it too. Other days are left as they are. */
export function onlyOpen(days: SoloDay[], date: string, open: readonly string[]): SoloDay[] {
  return days.map((d) =>
    d.date !== date ? d : { ...d, slots: d.slots.map((s) => (s.isAvailable && !open.includes(s.time24) ? { ...s, isAvailable: false } : s)) }
  );
}

/** The rows a Smart tip would book: who it keeps, and "Any" for the rows it switches. */
export function tipRows(rows: readonly { serviceId: string }[], tip: SmartTip) {
  return rows.map((r, i) => ({ serviceId: r.serviceId, personId: tip.therapistIds[i] }));
}

/** A tip stands unless bookX, asked about the tip's own rows, doesn't list its start. No answer: it stands. */
export function tipStands(tip: SmartTip, open: readonly string[] | null | undefined): boolean {
  return !open || open.includes(tip.time24);
}

/**
 * ZAPP-10 / ZAPP-14: one day of a several-service visit, worked out as useVisitTimes does: ask bookX about "Any" starts, then
 * about the tip's own rows. No answer: ours stand.
 */
export async function visitDay(
  reader: AvailabilityReader,
  orgSlug: string,
  branchId: string,
  date: string,
  rows: readonly { serviceId: string; minutes: number; personId: string | null }[],
  lists: Record<string, EngineTherapist[] | null>,
  data: VisitRead,
  enableRooms: boolean,
  onlineCapacity: number | null
): Promise<{ day: SoloDay; tip: SmartTip | null }> {
  const segments = visitSegments(rows, lists, data);
  const input = visitInput(data, enableRooms, onlineCapacity);
  const day = computeSoloSlots({ ...input, dates: [date], segments })[0];
  const firstTip = day.isClosed ? null : findSmartTip(input, date, segments);

  const ask = async (asked: typeof rows | ReturnType<typeof tipRows>, tipped: boolean) => {
    const key = openTimesKey(orgSlug, branchId, day, asked, 0, tipped);
    if (!key) return null;
    const [, , , askedRows, step] = JSON.parse(key) as [string, string, string, { serviceId: string; therapistId: string | null }[], 15 | 30];
    return reader.openTimes(orgSlug, branchId, date, askedRows, step);
  };
  const open = await ask(rows, Boolean(firstTip));
  const shown = open ? onlyOpen([day], date, open)[0] : day;
  let tip = open && !day.isClosed ? findSmartTip(input, date, segments, open) : firstTip;
  if (tip && !tipStands(tip, await ask(tipRows(rows, tip), true))) tip = null;
  return { day: shown, tip };
}
