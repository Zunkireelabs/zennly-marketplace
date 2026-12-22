/**
 * ZAPP-10: one day's free times for the app, from the same reads and rules as the booking pages (free-times.ts).
 * Unlike the pages it reads only the day asked for, and a read that fails is an error, never an empty day.
 */
import "server-only";
import { getProvider } from "@/lib/providers-data";
import { ANY_STAFF, datesBetween, lastBookableDay, resolveStaffChoice } from "./booking-route";
import { computeSoloSlots, findSmartTip, getNepalToday, type ClosedReason, type SmartTip, type SoloDay } from "./engine-availability";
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
import { onlyOpen, openTimesKey, publicReader, readWindow, soloInput, soloStaffFilter, tipRows, tipStands, visitInput, visitSegments } from "./free-times";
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
  smartTip: SmartTip | null;
};

export type TimesResult =
  | { ok: true; data: DayTimes }
  | { ok: false; status: 400 | 404 | 503; code: "INVALID_REQUEST" | "NOT_FOUND" | "UNAVAILABLE" };

const invalid = { ok: false, status: 400, code: "INVALID_REQUEST" } as const;
const notFound = { ok: false, status: 404, code: "NOT_FOUND" } as const;
const unavailable = { ok: false, status: 503, code: "UNAVAILABLE" } as const;

export async function readDayTimes({ slug, branch: branchId, date, services: ids, staff }: TimesQuery): Promise<TimesResult> {
  if (!branchId || !date || ids.length === 0 || new Set(ids).size !== ids.length) return invalid;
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
  if (!datesBetween(minDate, maxDate).includes(date)) return invalid;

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
  const answer = (day: SoloDay, smartTip: SmartTip | null): TimesResult => ({
    ok: true,
    data: {
      date,
      minDate,
      maxDate,
      closed: day.isClosed,
      closedReason: day.closedReason,
      times: day.slots.filter((s) => s.isAvailable).map((s) => s.time24),
      smartTip,
    },
  });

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
      fetchEngineAvailabilityWindow(branchId, date, date, { serviceId: service.id, durationMinutes: service.minutes }),
      fetchEngineClosedRanges(branchId, date, date),
      fetchEngineBranchHours(branchId),
      staffFilter ? fetchEngineTherapistWindow(orgSlug, branchId, date, date) : null,
      staffFilter ? { male: 0, female: 0 } : fetchEngineGenderHeadcount(orgSlug, branchId, service.id),
    ]);
    if (!window || !closedRanges || !hours || !genderCounts || (staffFilter && !therapistWindow)) return unavailable;
    const input = soloInput(
      { ...window, therapistWindow, closedRanges, hours },
      { staffFilter, totalMinutes: service.minutes, enableRooms: org.enableRooms, genderCounts, onlineCapacity: capacity }
    );
    return answer(computeSoloSlots({ ...input, dates: [date] })[0], null);
  }

  const lists = await fetchEngineStaffByService(orgSlug, branchId, ids, !staffOn);
  if (ids.some((id) => !lists[id])) return unavailable;
  if (people.some((person, i) => person && !lists[ids[i]]!.some((t) => t.id === person))) return invalid;
  const rows = picked.map((s, i) => ({ serviceId: s.id, minutes: s.minutes, personId: people[i] }));
  const data = await readWindow(publicReader, orgSlug, branchId, date, date, picked, staffOn);
  if (!data) return unavailable;

  const segments = visitSegments(rows, lists, data);
  const input = visitInput(data, org.enableRooms, capacity);
  const day = computeSoloSlots({ ...input, dates: [date], segments })[0];
  const firstTip = day.isClosed ? null : findSmartTip(input, date, segments);

  // As useVisitTimes does: ask bookX about "Any" starts, then about the tip's own rows. No answer: ours stand.
  const ask = async (asked: typeof rows | ReturnType<typeof tipRows>, tipped: boolean) => {
    const key = openTimesKey(orgSlug, branchId, day, asked, 0, tipped);
    if (!key) return null;
    const [, , , askedRows, step] = JSON.parse(key) as [string, string, string, { serviceId: string; therapistId: string | null }[], 15 | 30];
    return publicReader.openTimes(orgSlug, branchId, date, askedRows, step);
  };
  const open = await ask(rows, Boolean(firstTip));
  const shown = open ? onlyOpen([day], date, open)[0] : day;
  const tip = open && !day.isClosed ? findSmartTip(input, date, segments, open) : firstTip;
  if (!tip) return answer(shown, null);
  return answer(shown, tipStands(tip, await ask(tipRows(rows, tip), true)) ? tip : null);
}
