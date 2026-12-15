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
  fetchEngineTherapistWindow,
  type EngineTherapist,
} from "@/lib/booking/engine-data";
import type { useEngineBooking } from "@/lib/booking/use-engine-booking";

/** ZMKT-83: free times for a several-service visit. The single-service flow keeps its own reads (A2). */

/** null = a read failed: no times are offered. */
async function readWindow(orgSlug: string, branchId: string, start: string, end: string, services: { id: string; minutes: number }[], staffOn: boolean) {
  const [windows, closedRanges, hours, busy, headcounts] = await Promise.all([
    // Once per service: bookX's "no_staff" starts depend on the service and its duration.
    Promise.all(services.map((s) => fetchEngineAvailabilityWindow(branchId, start, end, { serviceId: s.id, durationMinutes: s.minutes }))),
    fetchEngineClosedRanges(branchId, start, end),
    fetchEngineBranchHours(branchId),
    fetchEngineTherapistWindow(orgSlug, branchId, start, end),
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

export function useVisitTimes({
  engine,
  orgSlug,
  on,
  branchReady,
  rows,
  lists,
  date,
  time,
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
    readWindow(orgSlug, branchId, minISO, maxISO, picked, staffOn).then((data) => !cancelled && setRead({ key, data }));
    return () => {
      cancelled = true;
    };
  }, [key, orgSlug, branchId, services, minISO, maxISO, staffOn]);
  /** undefined = loading, null = couldn't be read. */
  const data = read && read.key === key ? read.data : undefined;

  const rowsKey = rows.map((r) => `${r.serviceId}:${r.minutes}:${r.personId ?? ""}`).join(",");
  const capacity = branch?.onlineBookingCapacity ?? null;
  const { days, tips } = useMemo(() => {
    const none: { days: SoloDay[] | null; tips: Map<string, SmartTip | null> } = { days: null, tips: new Map() };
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
    return { days: all, tips: new Map(all.map((d) => [d.date, d.isClosed ? null : findSmartTip(input, d.date, segments)])) };
    // `rows` is rebuilt every render; rowsKey says when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, rowsKey, lists, engine.enableRooms, capacity, minISO, maxISO]);

  const busy = useMemo(() => (data ? buildTherapistOccupancy(data.busy) : null), [data]);

  return {
    days,
    tips,
    minISO,
    failed: data === null,
    refresh: () => setTick((t) => t + 1),
    /** A9: with a time chosen, a person who is not free for that service's own span says so. */
    busyNote: (serviceId: string, personId: string): string | null => {
      const i = rows.findIndex((r) => r.serviceId === serviceId);
      if (!time || !busy || i < 0) return null;
      const start = rows.slice(0, i).reduce((sum, r) => sum + r.minutes, timeToMinutes(time));
      const day = date && date >= minISO ? date : minISO;
      return isTherapistFree(busy, personId, day, start, rows[i].minutes) ? null : `Not free at ${minutesToTime12(start)}`;
    },
  };
}
