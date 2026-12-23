/**
 * ZAPP-10: one day's free times for the app, from the same reads and rules as the booking pages (free-times.ts).
 * Unlike the pages it reads only the day asked for, and a read that fails is an error, never an empty day.
 */
import "server-only";
import { getProvider } from "@/lib/providers-data";
import { ANY_STAFF, datesBetween, lastBookableDay, resolveStaffChoice } from "./booking-route";
import { computeSoloSlots, findSmartTip, getNepalToday, type ClosedReason, type Segment, type SmartTip, type SoloDay } from "./engine-availability";
import {
  fetchEngineAvailabilityWindow,
  fetchEngineBranchHours,
  fetchEngineClosedRanges,
  fetchEngineGenderHeadcount,
  fetchEngineStaffByService,
  fetchEngineTherapists,
  fetchEngineTherapistWindow,
  readEngineCoupleServiceIds,
  readEngineOnlineBooking,
} from "./engine-data";
import { isEngineActive } from "./engine-flag";
import { servicesForBranch } from "./engine-shapes";
import { publicReader, readWindow, soloInput, soloStaffFilter, visitDay, visitInput, visitSegments } from "./free-times";
import { applyLive, loadLiveServices } from "./load-provider";
import { getProviderBookingStatus, isBookable } from "./studio-status";

export type TimesQuery = { slug: string; branch: string; date: string; services: string[]; staff: string[] };

export type DayTimes = {
  date: string;
  minDate: string;
  maxDate: string;
  closed: boolean;
  closedReason: ClosedReason | null;
  times: string[];
  /** The day's other starts, shown greyed out: with `times`, the website's grid. */
  taken: string[];
  smartTip: SmartTip | null;
};

type Failure = { ok: false; status: 400 | 404 | 503; code: "INVALID_REQUEST" | "NOT_FOUND" | "UNAVAILABLE" };
export type TimesResult = { ok: true; data: DayTimes } | Failure;

/** ZAPP-15: one day of the date strip. */
export type StripDay = { date: string; closed: boolean; closedReason: ClosedReason | null; full: boolean };
export type DaysResult = { ok: true; data: { days: StripDay[] } } | Failure;

export const takenTimes = (day: SoloDay) => (day.isClosed ? [] : day.slots.filter((s) => !s.isAvailable && !s.isPast).map((s) => s.time24));

/**
 * The website's date strip: "Closed", or "Full" when no start fits and (several services) no Smart tip would show.
 * As there, bookX's open_times isn't asked per day, so a day can look open and turn out full when tapped.
 */
export function stripDays(
  input: Omit<Parameters<typeof computeSoloSlots>[0], "dates" | "segments">,
  dates: string[],
  segments?: Segment[],
  tipShows: (tip: SmartTip) => boolean = () => true
): StripDay[] {
  return computeSoloSlots({ ...input, dates, segments }).map((day) => {
    let full = !day.isClosed && !day.slots.some((s) => s.isAvailable);
    if (full && segments) {
      const tip = findSmartTip(input, day.date, segments);
      full = !tip || !tipShows(tip);
    }
    return { date: day.date, closed: day.isClosed, closedReason: day.closedReason, full };
  });
}

const invalid = { ok: false, status: 400, code: "INVALID_REQUEST" } as const;
const notFound = { ok: false, status: 404, code: "NOT_FOUND" } as const;
const unavailable = { ok: false, status: 503, code: "UNAVAILABLE" } as const;

/** Checks the input and reads what the days are worked out from: one day, or (date null) the whole booking window. */
async function readBooking({ slug, branch: branchId, services: ids, staff }: Omit<TimesQuery, "date">, date: string | null) {
  if (!branchId || date === "" || ids.length === 0 || new Set(ids).size !== ids.length) return invalid;
  // One staff value covers every service (as in the booking URL); otherwise one per service, in order.
  if (staff.length > 1 && staff.length !== ids.length) return invalid;

  const provider = await getProvider(slug);
  if (!provider || !isEngineActive(provider.engineProviderId)) return notFound;
  const orgSlug = provider.engineProviderId!;
  const status = await getProviderBookingStatus(orgSlug, { allowStale: true });
  if (status.status === "error") return unavailable;
  if (!isBookable(status)) return notFound;

  // What the booking pages start from: org, branches and services. No seed = part of it couldn't be read.
  const live = await loadLiveServices(provider);
  if (!live?.seed) return unavailable;
  applyLive(provider, live);
  const { org, branches } = live.seed;
  const branch = branches.find((b) => b.id === branchId);
  if (!branch) return notFound;
  const offered = servicesForBranch(live.seed, branchId);
  const picked: { id: string; minutes: number; isCombo: boolean }[] = [];
  for (const id of ids) {
    const service = offered.find((s) => s.id === id);
    const listed = provider.services.find((s) => s.id === id);
    if (!service || !listed) return notFound;
    picked.push({ id, minutes: Math.max(...listed.durations), isCombo: service.isCombo });
  }

  const minDate = getNepalToday();
  const maxDate = lastBookableDay(minDate, branch.advanceBookingDays ?? 30);
  if (date !== null && !datesBetween(minDate, maxDate).includes(date)) return invalid;
  const [start, end] = date === null ? [minDate, maxDate] : [date, date];

  const online = await readEngineOnlineBooking(orgSlug);
  if (!online) return unavailable;
  if (ids.length > online.maxServices) return invalid;
  if (ids.length > 1) {
    const couples = await readEngineCoupleServiceIds(orgSlug);
    if (!couples) return unavailable;
    if (picked.some((s) => s.isCombo || couples.includes(s.id))) return invalid;
  }

  // Staff choice off: every row is "Any", whatever was asked (A18).
  const staffOn = org.showStaffSelection;
  const people = ids.map((_, i) => {
    const value = staff.length === 1 ? staff[0] : staff[i];
    return !staffOn || !value || value === ANY_STAFF ? null : value;
  });
  const capacity = branch.onlineBookingCapacity;
  const found = { ok: true, minDate, maxDate, orgSlug, branchId, enableRooms: org.enableRooms, capacity } as const;

  // The pages take one of two paths, by the studio's max and not by how many services were picked.
  if (online.maxServices < 2) {
    const [service] = picked;
    const [person] = people;
    let eligible: string[] = [];
    if (staffOn) {
      const therapists = await fetchEngineTherapists(orgSlug, branchId, [service.id]);
      if (!therapists) return unavailable;
      eligible = therapists.map((t) => t.id);
      if (person && !eligible.includes(person)) return invalid;
    }
    const staffFilter = staffOn ? (soloStaffFilter(resolveStaffChoice(person ?? ANY_STAFF, eligible), eligible) ?? null) : null;
    const [window, closedRanges, hours, therapistWindow, genderCounts] = await Promise.all([
      fetchEngineAvailabilityWindow(branchId, start, end, { serviceId: service.id, durationMinutes: service.minutes }),
      fetchEngineClosedRanges(branchId, start, end),
      fetchEngineBranchHours(branchId),
      staffFilter ? fetchEngineTherapistWindow(orgSlug, branchId, start, end) : null,
      staffFilter ? { male: 0, female: 0 } : fetchEngineGenderHeadcount(orgSlug, branchId, service.id),
    ]);
    if (!window || !closedRanges || !hours || !genderCounts || (staffFilter && !therapistWindow)) return unavailable;
    const input = soloInput(
      { ...window, therapistWindow, closedRanges, hours },
      { staffFilter, totalMinutes: service.minutes, enableRooms: org.enableRooms, genderCounts, onlineCapacity: capacity }
    );
    return { ...found, solo: input, visit: null };
  }

  const lists = await fetchEngineStaffByService(orgSlug, branchId, ids, !staffOn);
  if (ids.some((id) => !lists[id])) return unavailable;
  if (people.some((person, i) => person && !lists[ids[i]]!.some((t) => t.id === person))) return invalid;
  const rows = picked.map((s, i) => ({ serviceId: s.id, minutes: s.minutes, personId: people[i] }));
  const data = await readWindow(publicReader, orgSlug, branchId, start, end, picked, staffOn);
  if (!data) return unavailable;
  return { ...found, solo: null, visit: { rows, lists, data } };
}

export async function readDayTimes({ date, ...query }: TimesQuery): Promise<TimesResult> {
  const read = await readBooking(query, date);
  if (!read.ok) return read;
  const { minDate, maxDate, orgSlug, branchId, enableRooms, capacity, solo, visit } = read;
  const { day, tip } = visit
    ? await visitDay(publicReader, orgSlug, branchId, date, visit.rows, visit.lists, visit.data, enableRooms, capacity)
    : { day: computeSoloSlots({ ...solo, dates: [date] })[0], tip: null };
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
      smartTip: tip,
    },
  };
}

/** ZAPP-15: every day from today to the last bookable one, from one read of the window, as the booking pages do. */
export async function readStripDays(query: Omit<TimesQuery, "date">): Promise<DaysResult> {
  const read = await readBooking(query, null);
  if (!read.ok) return read;
  const { minDate, maxDate, enableRooms, capacity, solo, visit } = read;
  const dates = datesBetween(minDate, maxDate);
  const days = visit
    ? stripDays(visitInput(visit.data, enableRooms, capacity), dates, visitSegments(visit.rows, visit.lists, visit.data))
    : stripDays(solo, dates);
  return { ok: true, data: { days } };
}
