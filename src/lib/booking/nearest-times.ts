import { timeToMinutes, type SoloDay } from "./engine-availability";

/**
 * Helpers over the days computeSoloSlots returns, for the two places a customer needs "what else is
 * free": a booking that was refused (the nearest times) and a professional with nothing on the chosen
 * day (the next day they are free). Pure, so they can be tested.
 */

export type NearTime = { date: string; time24: string; time12: string };

const DAY_MS = 86400000;
const dayNumber = (iso: string) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY_MS);

/** The `count` free times closest to the wanted one (the wanted one itself left out), earliest first. */
export function nearestFreeTimes(days: readonly SoloDay[], want: { date: string; time24: string }, count = 3): NearTime[] {
  const wantMinutes = timeToMinutes(want.time24);
  const wantDay = dayNumber(want.date);
  const found: { near: NearTime; distance: number }[] = [];
  for (const day of days) {
    if (day.isClosed) continue;
    for (const slot of day.slots) {
      if (!slot.isAvailable || slot.isPast) continue;
      const minutes = timeToMinutes(slot.time24);
      if (day.date === want.date && minutes === wantMinutes) continue;
      found.push({
        near: { date: day.date, time24: slot.time24, time12: slot.time12 },
        distance: Math.abs((dayNumber(day.date) - wantDay) * 1440 + minutes - wantMinutes),
      });
    }
  }
  return found
    .sort((a, b) => a.distance - b.distance || (a.near.date + a.near.time24 < b.near.date + b.near.time24 ? -1 : 1))
    .slice(0, count)
    .map((f) => f.near)
    .sort((a, b) => (a.date + a.time24 < b.date + b.time24 ? -1 : 1));
}

/** The first day after `date` with a free time, or null. */
export function nextFreeDay(days: readonly SoloDay[], date: string): string | null {
  return days.find((d) => d.date > date && !d.isClosed && d.slots.some((s) => s.isAvailable && !s.isPast))?.date ?? null;
}

/** The failures where the same professional and service are fine but the time is gone: offer nearby times. */
const TIME_GONE = new Set(["THERAPIST_CONFLICT", "ROOM_FULL", "ROOMS_FULL", "BRANCH_ONLINE_CAPACITY", "ANY_CAPACITY_FULL"]);
/** The failures that are about the professional: send the customer back to choose again. */
const STAFF_PROBLEM = new Set(["THERAPIST_NOT_ELIGIBLE", "THERAPIST_INACTIVE", "THERAPIST_ABSENT", "THERAPIST_CHECKED_OUT", "INVALID_THERAPIST", "THERAPIST_NOT_ONLINE", "THERAPIST_NOT_FOUND"]);

export const isTimeGoneCode = (code: string | undefined | null): boolean => Boolean(code && TIME_GONE.has(code));
export const isStaffProblemCode = (code: string | undefined | null): boolean => Boolean(code && STAFF_PROBLEM.has(code));

/** ZMKT-87 (B6): in a several-service visit, everything about the slot or the staff offers other start times. */
const OTHER_SLOT = new Set(["OVERLAP", "BLOCKED", "ON_BREAK", "ON_LEAVE", "OFF_SHIFT", "OTHER_BRANCH", "INVALID_ROOM", "ROOM_INACTIVE"]);
export const isVisitSlotCode = (code: string | undefined | null): boolean =>
  isTimeGoneCode(code) || isStaffProblemCode(code) || Boolean(code && OTHER_SLOT.has(code));
