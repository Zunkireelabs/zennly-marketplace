"use client";

import { useEffect, useMemo, useState } from "react";
import {
  buildTherapistOccupancy,
  computeSoloSlots,
  findSmartTip,
  getNepalToday,
  isTherapistFree,
  minutesToTime12,
  timeToMinutes,
  type Segment,
  type SmartTip,
  type SoloDay,
} from "@/lib/booking/engine-availability";
import { datesBetween, lastBookableDay } from "@/lib/booking/booking-route";
import {
  fetchEngineAvailabilityWindow,
  fetchEngineBranchHours,
  fetchEngineClosedRanges,
  fetchEngineGenderHeadcount,
  fetchEngineOpenAnyTimes,
  fetchEngineTherapistWindow,
  type AvailabilityReader,
  type EngineTherapist,
} from "@/lib/booking/engine-data";
import type { useEngineBooking } from "@/lib/booking/use-engine-booking";

/** ZMKT-83: free times for a several-service visit. The single-service flow keeps its own reads (A2). */

/** The booking pages' busy-time reads: bookX's public ones. Wrapped, so each is looked up when it is called. */
const publicReader: AvailabilityReader = {
  therapistWindow: (...a) => fetchEngineTherapistWindow(...a),
  branchWindow: (...a) => fetchEngineAvailabilityWindow(...a),
  openTimes: (...a) => fetchEngineOpenAnyTimes(...a),
};

/** null = a read failed: no times are offered. */
async function readWindow(reader: AvailabilityReader, orgSlug: string, branchId: string, start: string, end: string, services: { id: string; minutes: number }[], staffOn: boolean) {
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

/**
 * ZMKT-87 (B14b): the days the nearest times after a refusal may come from. null: no list to hold them to,
 * so all of them. A list: only its starts on the refused date (we have no list for other days).
 * undefined: still asking.
 */
export function refusalDays(days: SoloDay[], date: string, open: readonly string[] | null | undefined): SoloDay[] {
  if (open === null) return days;
  return open ? onlyOpen(days, date, open).filter((d) => d.date === date) : [];
}

/** The rows a Smart tip would book: who it keeps, and "Any" for the rows it switches. */
export function tipRows(rows: readonly { serviceId: string }[], tip: SmartTip) {
  return rows.map((r, i) => ({ serviceId: r.serviceId, personId: tip.therapistIds[i] }));
}

/** A tip stands unless bookX, asked about the tip's own rows, doesn't list its start. No answer: it stands. */
export function tipStands(tip: SmartTip, open: readonly string[] | null | undefined): boolean {
  return !open || open.includes(tip.time24);
}

/** bookX's answer to one openTimesKey question. null = couldn't be read; undefined = none yet, or nothing asked. */
function useOpenTimes(key: string | null, reader: AvailabilityReader): string[] | null | undefined {
  const [got, setGot] = useState<{ key: string; times: string[] | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const [org, branch, day, asked, step] = JSON.parse(key) as [string, string, string, { serviceId: string; therapistId: string | null }[], 15 | 30];
    reader.openTimes(org, branch, day, asked, step).then((times) => !cancelled && setGot({ key, times }));
    return () => {
      cancelled = true;
    };
  }, [key, reader]);
  return got && got.key === key ? got.times : undefined;
}

export function useVisitTimes({
  engine,
  orgSlug,
  on,
  branchReady,
  rows,
  lists,
  date,
  time,
  picking,
  refused,
  reader = publicReader,
}: {
  engine: ReturnType<typeof useEngineBooking>;
  orgSlug: string | undefined;
  on: boolean;
  branchReady: boolean;
  rows: { serviceId: string; minutes: number; personId: string | null }[];
  lists: Record<string, EngineTherapist[] | null>;
  /** The day and time in the URL. */
  date: string | undefined;
  time: string | undefined;
  /** The Time step is showing. */
  picking: boolean;
  /** The date of a booking just refused on Confirm. */
  refused: string | undefined;
  /** ZMKT-125: where busy times come from. Must keep its identity between renders. The booking pages use the public reads. */
  reader?: AvailabilityReader;
}) {
  const staffOn = engine.showStaffSelection;
  const branch = engine.selectedBranch;
  const branchId = branch?.id;
  const advance = branch?.advanceBookingDays ?? 30;
  const minISO = useMemo(() => getNepalToday(), []);
  const maxISO = lastBookableDay(minISO, advance);

  const [tick, setTick] = useState(0);
  const services = rows.map((r) => `${r.serviceId}:${r.minutes}`).join(",");
  const key = on && branchReady && engine.orgLoaded && orgSlug && branchId && services ? [branchId, services, staffOn, maxISO, tick].join("|") : null;
  const [read, setRead] = useState<{ key: string; data: Awaited<ReturnType<typeof readWindow>> } | null>(null);
  useEffect(() => {
    if (!key || !orgSlug || !branchId) return;
    let cancelled = false;
    const picked = services.split(",").map((s) => {
      const at = s.lastIndexOf(":");
      return { id: s.slice(0, at), minutes: Number(s.slice(at + 1)) };
    });
    readWindow(reader, orgSlug, branchId, minISO, maxISO, picked, staffOn).then((data) => !cancelled && setRead({ key, data }));
    return () => {
      cancelled = true;
    };
  }, [key, orgSlug, branchId, services, minISO, maxISO, staffOn, reader]);
  /** undefined = loading, null = couldn't be read. */
  const data = read && read.key === key ? read.data : undefined;

  const rowsKey = rows.map((r) => `${r.serviceId}:${r.minutes}:${r.personId ?? ""}`).join(",");
  const capacity = branch?.onlineBookingCapacity ?? null;
  const { days, tips, tipOn } = useMemo(() => {
    const none: { days: SoloDay[] | null; tips: Map<string, SmartTip | null>; tipOn: (date: string, open: readonly string[]) => SmartTip | null } = {
      days: null,
      tips: new Map(),
      tipOn: () => null,
    };
    if (!data || rows.length === 0 || !rows.every((r) => lists[r.serviceId])) return none;
    const segments: Segment[] = rows.map((r) => ({
      durationMinutes: r.minutes,
      therapistId: r.personId,
      eligibleIds: lists[r.serviceId]!.map((t) => t.id),
      noStaffStarts: data.noStaff[r.serviceId],
      genderCounts: data.genderCounts?.[r.serviceId],
    }));
    const input = {
      rooms: data.rooms,
      bookings: data.bookings,
      therapistWindowRows: data.busy,
      therapistWindowError: false,
      therapistFilter: null,
      durationMinutes: 0, // not used with segments
      genderPreference: "no-preference" as const,
      enableRooms: engine.enableRooms,
      therapistCounts: { male: 0, female: 0 },
      closedRanges: data.closedRanges,
      hours: data.hours,
      onlineCapacity: capacity,
    };
    const all = computeSoloSlots({ ...input, dates: datesBetween(minISO, maxISO), segments });
    return {
      days: all,
      tips: new Map(all.map((d) => [d.date, d.isClosed ? null : findSmartTip(input, d.date, segments)])),
      tipOn: (date: string, open: readonly string[]) => findSmartTip(input, date, segments, open),
    };
    // `rows` is rebuilt every render; rowsKey says when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, rowsKey, lists, engine.enableRooms, capacity, minISO, maxISO]);

  const dayISO = date && date >= minISO ? date : minISO;
  // The day to ask bookX about: the one shown, or the one whose time was just refused.
  const askISO = picking ? dayISO : refused;
  const openKey =
    askISO && days && orgSlug && branchId ? openTimesKey(orgSlug, branchId, days.find((d) => d.date === askISO), rows, tick, Boolean(tips.get(askISO))) : null;
  const answer = useOpenTimes(openKey, reader);
  const asking = openKey !== null && answer === undefined;
  const shownList = picking ? (answer ?? null) : null;
  const offered = useMemo(() => (days && shownList ? onlyOpen(days, dayISO, shownList) : days), [days, shownList, dayISO]);
  const listTips = useMemo(() => (shownList ? new Map(tips).set(dayISO, tipOn(dayISO, shownList)) : tips), [tips, tipOn, shownList, dayISO]);

  // The shown day's tip switches someone to "Any", so bookX is asked about the tip's own rows too (B14c).
  // Only once the current rows are answered, so there is one tip to ask about.
  const tip = picking && !asking ? (listTips.get(dayISO) ?? null) : null;
  const tipKey = tip && orgSlug && branchId ? openTimesKey(orgSlug, branchId, days?.find((d) => d.date === dayISO), tipRows(rows, tip), tick, true) : null;
  const tipAnswer = useOpenTimes(tipKey, reader);
  const offeredTips = tip && !tipStands(tip, tipAnswer) ? new Map(listTips).set(dayISO, null) : listTips;
  // For refusalDays. No list to hold to: no Any row, or something couldn't be read.
  const refusedOpen =
    !on || !refused || rows.every((r) => r.personId !== null) || data === null || rows.some((r) => lists[r.serviceId] === null)
      ? null
      : !days
        ? undefined
        : !openKey
          ? [] // nothing of ours that day, so nothing to ask
          : answer;

  const busy = useMemo(() => (data ? buildTherapistOccupancy(data.busy) : null), [data]);

  return {
    days: offered,
    /** bookX hasn't answered for the day shown, or about its tip: neither is offered yet. */
    checking: picking && (asking || (tipKey !== null && tipAnswer === undefined)),
    refusedOpen,
    tips: offeredTips,
    minISO,
    failed: data === null,
    refresh: () => setTick((t) => t + 1),
    /** A9: with a time chosen, a person who is not free for that service's own span says so. */
    busyNote: (serviceId: string, personId: string): string | null => {
      const i = rows.findIndex((r) => r.serviceId === serviceId);
      if (!time || !busy || i < 0) return null;
      const start = rows.slice(0, i).reduce((sum, r) => sum + r.minutes, timeToMinutes(time));
      return isTherapistFree(busy, personId, dayISO, start, rows[i].minutes) ? null : `Not free at ${minutesToTime12(start)}`;
    },
  };
}
