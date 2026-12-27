import { readCancelCutoff, readRescheduleCutoff } from "./cancel-deadline";
import type { SupabaseClient } from "@supabase/supabase-js";

import { MAX_PICKS } from "./booking-route";
import { timeToMinutes, type BranchHours, type WeeklyHoursRow } from "./engine-availability";
import { getEngineClient } from "./engine-client";
import { needsPersonPrice, rowPrice, type PricedService } from "./engine-price";
import { narrowServicesToBranch, type ServiceLink } from "./engine-service-scope";
import {
  BRANCH_SELECT,
  ORG_SELECT,
  branchServices,
  toEngineBranch,
  toEngineOrg,
  toEngineService,
  type EngineBranch,
  type EngineOrg,
  type EngineService,
} from "./engine-shapes";

/**
 * Read-only fetchers against book-spa's project, mirroring its own src/services/api.js
 * functions of the same shape (fetchOrganizationBySlug, fetchBranchesByOrgId, fetchRooms,
 * fetchClosedDateRanges, fetchBranchAvailabilityWindow, fetchTherapistAvailabilityWindow,
 * fetchServiceEligibleGenderHeadcount, fetchBookableServicesByOrgSlug, fetchBookableTherapists).
 * Same project, same RLS, same anon-readable tables its own unauthenticated booking flow
 * already depends on — these aren't new grants, just the same reads from a second client.
 */

export type { EngineOrg, EngineBranch, EngineService } from "./engine-shapes";

export type EngineTherapist = {
  id: string;
  name: string;
  position: string | null;
  photoUrl: string | null;
  /** Personal fields: the RPC sends them NULL when the studio's staff selection is off. */
  rating: number | null;
  experienceYears: number | null;
  bio: string | null;
};

export type EngineRoom = { id: string; capacity: number };

export type EngineBooking = {
  booking_date: string;
  start_time: string;
  duration_minutes: number;
  room_id: string | null;
  therapist_gender: string | null;
  gender_preference: string | null;
  counts_as_online_capacity: boolean;
};

export type EngineTherapistBusyRow = {
  therapist_id: string | null;
  busy_date: string;
  start_time: string;
  duration_minutes: number;
};

export type ClosedRange = { startDate: string; endDate: string };

/** Mirrors fetchOrganizationBySlug's industries join (TenantContext.jsx's derivation of these flags). */
export async function fetchEngineOrg(orgSlug: string): Promise<EngineOrg | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.from("organizations").select(ORG_SELECT).eq("slug", orgSlug).eq("is_active", true).single();
  if (error || !data) return null;
  return toEngineOrg(data as Record<string, unknown>);
}

export async function fetchEngineBranches(orgId: string): Promise<EngineBranch[]> {
  const client = getEngineClient();
  if (!client) return [];
  const { data, error } = await client.from("branches").select(BRANCH_SELECT).eq("org_id", orgId).eq("is_active", true).order("name");
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map(toEngineBranch);
}

export { toEngineService };

export async function fetchEngineServices(orgSlug: string): Promise<EngineService[]> {
  const client = getEngineClient();
  if (!client) return [];
  const { data, error } = await client.rpc("public_get_bookable_services", { p_org_slug: orgSlug });
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map(toEngineService);
}

/**
 * Branch-scoped services — faithful port of fetchBookableServicesByOrgSlug(orgSlug, branchId)'s
 * narrowing (api.js): the org-wide list minus the branch's excluded_service_categories, minus
 * any service that's restricted to OTHER branches via branch_service_links. A service with no
 * rows in branch_service_links at all is unrestricted everywhere; one with rows is only
 * offered at the branches it's explicitly linked to. Getting this wrong offers a service a
 * branch doesn't actually do.
 */
export async function fetchEngineBranchServices(orgSlug: string, branchId: string): Promise<EngineService[]> {
  const client = getEngineClient();
  if (!client) return [];

  const [all, branchRes] = await Promise.all([
    fetchEngineServices(orgSlug),
    client.from("branches").select("excluded_service_categories").eq("id", branchId).single(),
  ]);
  if (all.length === 0) return [];

  const excluded: string[] = branchRes.data?.excluded_service_categories ?? [];
  const afterCategories = narrowServicesToBranch(all, excluded, null, branchId);
  if (afterCategories.length === 0) return [];

  const { data: links, error } = await client
    .from("branch_service_links")
    .select("service_id, branch_id")
    .in(
      "service_id",
      afterCategories.map((s) => s.id)
    );
  // Same narrowing as the server seed (engine-shapes.ts branchServices): categories are already applied.
  return branchServices(afterCategories, [], error ? null : ((links ?? null) as ServiceLink[] | null), branchId);
}

export async function fetchEngineTherapists(
  orgSlug: string,
  branchId: string,
  serviceIds: string[],
  /** ZMKT-83 (A18): true also lists ids for a studio with staff choice off (every personal field is then null). */
  forGroupBooking = false
): Promise<EngineTherapist[] | null> {
  const client = getEngineClient();
  if (!client) return [];
  const { data, error } = await client.rpc("public_get_bookable_therapists", {
    p_org_slug: orgSlug,
    p_branch_id: branchId,
    p_service_ids: serviceIds.length > 0 ? serviceIds : null,
    p_for_group_booking: forGroupBooking,
  });
  // null = the read failed. That is not the same as "nobody can do this": an empty list is a real answer.
  if (error || !data) return null;
  return (data as Record<string, unknown>[]).map((t) => ({
    id: String(t.id),
    name: String(t.name ?? ""),
    position: (t.position as string | null) ?? null,
    photoUrl: (t.photo_url as string | null) ?? null,
    rating: t.rating === null || t.rating === undefined || t.rating === "" || !Number.isFinite(Number(t.rating)) ? null : Number(t.rating),
    experienceYears: t.experience_years === null || t.experience_years === undefined || !Number.isFinite(Number(t.experience_years)) ? null : Number(t.experience_years),
    bio: typeof t.bio === "string" && t.bio.trim() ? t.bio : null,
  }));
}

/** null = couldn't be read. */
export async function fetchEngineRooms(branchId: string): Promise<EngineRoom[] | null> {
  const client = getEngineClient();
  if (!client) return [];
  const { data, error } = await client
    .from("rooms")
    .select("id, capacity")
    .eq("branch_id", branchId)
    .eq("is_active", true);
  if (error || !data) return null;
  return data.map((r) => ({ id: r.id, capacity: r.capacity ?? 1 }));
}

/** Number of active rooms, or null if it couldn't be read ("unknown" must not look like "none"). */
export async function fetchEngineRoomCount(branchId: string): Promise<number | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.from("rooms").select("id").eq("branch_id", branchId).eq("is_active", true);
  if (error || !data) return null;
  return data.length;
}

/** Adds n days to a YYYY-MM-DD string (UTC-safe, no timezone drift). */
function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const nextDay = (date: string) => addDays(date, 1);

const CHUNK_DAYS = 30;
const MAX_IN_FLIGHT = 4;

/**
 * bookX's PostgREST sends at most 1,000 rows per call and says nothing when it stops early (ZMKT-101).
 * count: "exact" tells us the real total; when it is more than we got, read the two halves of the dates
 * (in parallel) and join them. A single day still cut short, or any error, is null: unknown must never look free (ZMKT-55).
 */
async function rpcRange<T>(
  client: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
  startKey: string,
  endKey: string,
  start: string,
  end: string
): Promise<T[] | null> {
  const { data, error, count } = await client.rpc(fn, { ...args, [startKey]: start, [endKey]: end }, { count: "exact" });
  if (error || !data) return null;
  const rows = data as T[];
  if (count == null || count <= rows.length) return rows;
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
  if (days < 1) return null;
  const mid = addDays(start, Math.floor(days / 2));
  const [a, b] = await Promise.all([
    rpcRange<T>(client, fn, args, startKey, endKey, start, mid),
    rpcRange<T>(client, fn, args, startKey, endKey, nextDay(mid), end),
  ]);
  return a && b ? [...a, ...b] : null;
}

/** ZMKT-125: the fixed chunks (at most 30 days each, sized evenly) a long range is read in. Shared with the reschedule reads. */
export function dateChunks(start: string, end: string): [string, string][] {
  const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5) + 1;
  const n = Math.max(1, Math.ceil(days / CHUNK_DAYS));
  const chunks: [string, string][] = [];
  for (let i = 0, from = start; i < n; i++) {
    const size = Math.floor(days / n) + (i < days % n ? 1 : 0); // the first (days % n) chunks take one extra day
    chunks.push([from, addDays(from, size - 1)]);
    from = addDays(from, size);
  }
  return chunks;
}

/**
 * bookX works out the whole window before it cuts, so one long call costs full price: read fixed
 * chunks of at most 30 days instead (n = ceil(days / 30), sized evenly), at most 4 at a time.
 * Any chunk null → the whole read is null.
 */
async function rpcOverDates<T>(
  client: SupabaseClient,
  fn: string,
  args: Record<string, unknown>,
  startKey: string,
  endKey: string,
  start: string,
  end: string
): Promise<T[] | null> {
  const chunks = dateChunks(start, end);
  const out: (T[] | null)[] = [];
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < chunks.length) {
      const i = next++;
      out[i] = await rpcRange<T>(client, fn, args, startKey, endKey, ...chunks[i]);
      if (!out[i]) failed = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_IN_FLIGHT, chunks.length) }, worker));
  return failed ? null : out.flat() as T[];
}

/** Collapses a sorted list of closed dates into inclusive ranges. */
export function closedDatesToRanges(dates: string[]): ClosedRange[] {
  const ranges: ClosedRange[] = [];
  for (const date of [...dates].sort()) {
    const last = ranges[ranges.length - 1];
    if (last && nextDay(last.endDate) === date) last.endDate = date;
    else if (!last || date > last.endDate) ranges.push({ startDate: date, endDate: date });
  }
  return ranges;
}

/**
 * Dates the studio is closed to online booking, from book-spa's public_get_closed_dates RPC
 * (migration-390, granted to anon). NOT a direct manual_blocks read: anon has no SELECT policy on
 * that table, so a direct read returns [] and a closed day looks open. The RPC also expands
 * recurrence and exceptions server-side, so we never re-implement them.
 *
 * Returns null when the call fails — "we don't know" must not be treated as "open".
 */
export async function fetchEngineClosedRanges(
  branchId: string,
  startDate: string,
  endDate: string
): Promise<ClosedRange[] | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.rpc("public_get_closed_dates", {
    p_branch_id: branchId,
    p_start: startDate,
    p_end: endDate,
  });
  if (error || !data) return null;
  return closedDatesToRanges((data as { closed_date: string }[]).map((r) => r.closed_date));
}

/**
 * The branch's own opening hours: branch_working_hours rows exactly as stored plus
 * branches.open_time/close_time as the fallback (both anon-readable by RLS). Mirrors book-spa's
 * fetchBranchSlotHours. Returns null on failure so the drawer can refuse to offer slots rather
 * than guess a default range.
 */
export async function fetchEngineBranchHours(branchId: string): Promise<BranchHours | null> {
  const client = getEngineClient();
  if (!client) return null;
  const [weekly, branch] = await Promise.all([
    client.from("branch_working_hours").select("day_of_week, start_time, end_time, is_day_off").eq("branch_id", branchId),
    client.from("branches").select("open_time, close_time").eq("id", branchId).maybeSingle(),
  ]);
  if (weekly.error || branch.error) return null;
  return {
    weekly: (weekly.data ?? []) as WeeklyHoursRow[],
    openTime: branch.data?.open_time ?? null,
    closeTime: branch.data?.close_time ?? null,
  };
}

/** "date|HH:MM" start times nobody eligible is free for (bookX's 'no_staff' rows). */
export type NoStaffStarts = Set<string>;

/**
 * rooms + bookings for the branch's effective window, in one round trip like book-spa's fetchBranchAvailabilityWindow
 * (bookX src/services/api.js). With a service AND its duration, the studio's "staff must be available" start times
 * come back too (ZMKT-52, bookX migration 474): one row per start that must not be offered, matched on equality.
 */
export async function fetchEngineAvailabilityWindow(
  branchId: string,
  startDate: string,
  endDate: string,
  { serviceId, durationMinutes }: { serviceId?: string | null; durationMinutes?: number | null } = {}
): Promise<{ rooms: EngineRoom[]; bookings: EngineBooking[]; noStaffStarts: NoStaffStarts } | null> {
  const client = getEngineClient();
  if (!client) return null;
  const [rooms, bookingRows] = await Promise.all([
    fetchEngineRooms(branchId),
    rpcOverDates<EngineBooking & { source?: string }>(
      client,
      "public_check_branch_bookings_range",
      // bookX's rule: both or neither.
      { p_branch_id: branchId, ...(serviceId && durationMinutes ? { p_service_id: serviceId, p_duration_minutes: durationMinutes } : {}) },
      "p_start_date",
      "p_end_date",
      startDate,
      endDate
    ),
  ]);
  // null = couldn't be read (ZMKT-55): a failed bookings read must never look like "no bookings",
  // which would offer times that are already taken.
  if (rooms === null || bookingRows === null) return null;
  return toAvailabilityWindow(rooms, bookingRows);
}

/** ZMKT-125: the branch's range rows (from the public read or the reschedule route) as the window the slot code reads. */
export function toAvailabilityWindow(
  rooms: EngineRoom[],
  bookingRows: (EngineBooking & { source?: string })[]
): { rooms: EngineRoom[]; bookings: EngineBooking[]; noStaffStarts: NoStaffStarts } {
  // 'no_staff' rows are start times, not busy intervals: keep them out of the occupancy maps.
  const noStaffStarts: NoStaffStarts = new Set();
  const bookings: EngineBooking[] = [];
  for (const row of bookingRows) {
    if (row.source === "no_staff") noStaffStarts.add(`${row.booking_date}|${String(row.start_time).slice(0, 5)}`);
    else bookings.push(row);
  }
  return { rooms, bookings, noStaffStarts };
}

export async function fetchEngineTherapistWindow(
  orgSlug: string,
  branchId: string,
  startDate: string,
  endDate: string
): Promise<EngineTherapistBusyRow[] | null> {
  const client = getEngineClient();
  if (!client) return null;
  // null = couldn't be read: "unknown" must never look like "everyone is free".
  return rpcOverDates<EngineTherapistBusyRow>(
    client,
    "public_check_therapist_bookings_range",
    { p_org_slug: orgSlug, p_branch_id: branchId },
    "p_start_date",
    "p_end_date",
    startDate,
    endDate
  );
}

export async function fetchEngineGenderHeadcount(
  orgSlug: string,
  branchId: string,
  serviceId: string
): Promise<{ male: number; female: number } | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.rpc("public_get_service_eligible_gender_headcount", {
    p_org_slug: orgSlug,
    p_branch_id: branchId,
    p_service_id: serviceId,
  });
  // null = couldn't be read: "unknown" must never look like "no staff" (every day Fully booked).
  if (error || !data) return null;
  const row = (data as { male_count?: number; female_count?: number }[])[0] ?? {};
  return { male: row.male_count || 0, female: row.female_count || 0 };
}

/** ZMKT-83: each picked service's own list, one read each (p_service_ids keeps only people who do ALL of them). */
export async function fetchEngineStaffByService(
  orgSlug: string,
  branchId: string,
  serviceIds: readonly string[],
  forGroupBooking = false
): Promise<Record<string, EngineTherapist[] | null>> {
  return Object.fromEntries(
    await Promise.all(serviceIds.map(async (id) => [id, await fetchEngineTherapists(orgSlug, branchId, [id], forGroupBooking)] as const))
  );
}

/**
 * ZMKT-83 (A13): the ids bookX prices by who does them. Its own read, so EngineService and the server seed stay
 * as they were (A2). null = couldn't be read.
 */
export async function fetchEngineTieredServiceIds(orgSlug: string): Promise<Set<string> | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.rpc("public_get_bookable_services", { p_org_slug: orgSlug });
  if (error || !data) return null;
  return new Set((data as Record<string, unknown>[]).filter((r) => r.price_type === "tiered").map((r) => String(r.id)));
}

/** bookX's own price for this person, asked now. null = couldn't be read. A server must use this, never the kept one below. */
export async function readEnginePersonPrice(serviceId: string, therapistId: string, signal?: AbortSignal): Promise<number | null> {
  const call = getEngineClient()?.rpc("service_price_for_therapist", { p_service_id: serviceId, p_therapist_id: therapistId });
  // ZAPP-42: a signal closes the request and stops engineFetch's second try.
  const res = await (signal ? call?.abortSignal(signal) : call);
  const value = res && !res.error && res.data !== null ? Number(res.data) : NaN;
  return Number.isFinite(value) ? value : null;
}

// shortcut: kept for the tab's life, so a price changed mid-visit shows old until a reload; expire it if that matters.
const personPrices = new Map<string, Promise<number | null>>();

/** ZMKT-83 (A13): what this person charges for this service; reads only when needed. null = "Price at studio". */
export function fetchEnginePersonPrice(service: PricedService, therapistId: string): Promise<number | null> {
  if (!needsPersonPrice(service)) return Promise.resolve(rowPrice(service, therapistId));
  const key = `${service.id}:${therapistId}`;
  let price = personPrices.get(key);
  if (!price) {
    price = readEnginePersonPrice(service.id, therapistId).then((value) => {
      if (value === null) personPrices.delete(key); // a failed read is asked again next time
      return value;
    });
    personPrices.set(key, price);
  }
  return price;
}

export type EngineOnlineBooking = {
  /** 1 = several services is off. */
  maxServices: number;
  /** ZMKT-110: hours before the start a customer can still cancel online. Absent = the studio has it off. */
  cancelCutoffHours?: number;
  /** ZMKT-178: the same for rescheduling, as bookX has it (our server switch not applied). */
  rescheduleCutoffHours?: number;
};

/** A1: on only when the studio says ON with a whole max of 2 or more; anything else is 1. */
export function toOnlineBooking(on: unknown, max: unknown): EngineOnlineBooking {
  return { maxServices: on === true && typeof max === "number" && Number.isInteger(max) && max >= 2 ? Math.min(max, MAX_PICKS) : 1 };
}

/** ZMKT-87 (B9): the studio's own setting. A failed read, a missing function or anything odd reads as off. */
export async function fetchEngineOnlineBooking(orgSlug: string): Promise<EngineOnlineBooking> {
  return (await readEngineOnlineBooking(orgSlug)) ?? toOnlineBooking(false, 1);
}

/** The same read for a caller that must tell "off" from "couldn't be read" (ZAPP-10). null = not read. */
export async function readEngineOnlineBooking(orgSlug: string): Promise<EngineOnlineBooking | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.rpc("public_get_online_booking_settings", { p_org_slug: orgSlug });
  if (error) return null;
  const row = data as { multi_service_bookings?: unknown; max_online_services?: unknown } | null;
  const settings = toOnlineBooking(row?.multi_service_bookings, row?.max_online_services);
  const cutoff = readCancelCutoff(row);
  const move = readRescheduleCutoff(row);
  return { ...settings, ...(cutoff !== null && { cancelCutoffHours: cutoff }), ...(move !== null && { rescheduleCutoffHours: move }) };
}

/**
 * ZMKT-87: couple services are booked on their own, like combos. Its own read, so EngineService and the server
 * seed stay as they were (A2). Before bookX's migration 514 there is no is_couple column: none are couple.
 */
export async function fetchEngineCoupleServiceIds(orgSlug: string): Promise<string[]> {
  return (await readEngineCoupleServiceIds(orgSlug)) ?? [];
}

/** null = couldn't be read (ZAPP-10). */
export async function readEngineCoupleServiceIds(orgSlug: string): Promise<string[] | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.rpc("public_get_bookable_services", { p_org_slug: orgSlug });
  if (error || !data) return null;
  return (data as Record<string, unknown>[]).filter((r) => r.is_couple === true).map((r) => String(r.id));
}

export type VisitQuote =
  | { ok: true; total: number; rows: { name: string; minutes: number; price: number }[] }
  | { ok: false; errorCode: string; rowIndex: number | null };

/** bookX's public_quote_visit reply. null = not a reply we can read. Rows come back in row_index order. */
export function toVisitQuote(data: unknown, rowCount: number): VisitQuote | null {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  if (d.success === false) {
    return { ok: false, errorCode: String(d.error_code ?? "UNEXPECTED_ERROR"), rowIndex: typeof d.row_index === "number" ? d.row_index : null };
  }
  if (d.success !== true || !Array.isArray(d.rows) || d.rows.length !== rowCount) return null;
  const rows = (d.rows as Record<string, unknown>[])
    .slice()
    .sort((a, b) => Number(a.row_index) - Number(b.row_index))
    .map((r) => ({
      name: typeof r.service_name === "string" ? r.service_name : "",
      minutes: timeToMinutes(String(r.end_time)) - timeToMinutes(String(r.start_time)),
      price: Number(r.final_amount ?? NaN),
    }));
  const total = Number(d.total ?? NaN);
  if (!Number.isFinite(total) || rows.some((r) => !(r.minutes > 0) || !Number.isFinite(r.price))) return null;
  return { ok: true, total, rows };
}

/** ZMKT-87 (B3): what bookX would charge for these rows from this start. No availability check. null = couldn't be read. */
export async function fetchEngineQuote(
  orgSlug: string,
  branchId: string,
  date: string,
  /** HH:MM */
  time: string,
  rows: readonly { serviceId: string; therapistId: string | null }[]
): Promise<VisitQuote | null> {
  const client = getEngineClient();
  if (!client) return null;
  const { data, error } = await client.rpc("public_quote_visit", {
    p_org_slug: orgSlug,
    p_branch_id: branchId,
    p_date: date,
    p_start_time: `${time}:00`,
    p_rows: rows.map((r) => ({ service_id: r.serviceId, therapist_id: r.therapistId })),
  });
  return error ? null : toVisitQuote(data, rows.length);
}

/** bookX's public_get_open_any_times reply. null = a refusal, or nothing we can read. */
export function toOpenAnyTimes(data: unknown): string[] | null {
  const d = data as { success?: unknown; times?: unknown } | null;
  return d?.success === true && Array.isArray(d.times) && d.times.every((t) => typeof t === "string" && /^\d\d:\d\d$/.test(t)) ? d.times : null;
}

let openTimesWarned = false;

/**
 * ZMKT-87 (B14): the visit starts on this day where bookX's create still has someone for every "Any" row.
 * Named rows are not searched. null (an error, no such function yet, an odd reply): the caller keeps its own starts.
 */
export async function fetchEngineOpenAnyTimes(
  orgSlug: string,
  branchId: string,
  date: string,
  rows: readonly { serviceId: string; therapistId: string | null }[],
  stepMinutes: 15 | 30
): Promise<string[] | null> {
  const client = getEngineClient();
  if (!client) return null;
  const reply = await Promise.race([
    client.rpc("public_get_open_any_times", {
      p_org_slug: orgSlug,
      p_branch_id: branchId,
      p_date: date,
      // One gender preference for the whole visit: our create sends none.
      p_rows: rows.map((r) => ({ service_id: r.serviceId, therapist_id: r.therapistId, gender_preference: null })),
      p_step_min: stepMinutes,
    }),
    // A reply that never comes must not leave the Time step loading.
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timed out")), 4000)),
  ]).catch((error: Error) => ({ data: null, error }));
  const times = reply.error ? null : toOpenAnyTimes(reply.data);
  if (!times && !openTimesWarned) {
    openTimesWarned = true;
    console.warn("[booking] bookX's open Any times couldn't be read; showing our own", reply.error?.message ?? (reply.data as { error_code?: unknown } | null)?.error_code);
  }
  return times;
}

/**
 * ZMKT-125: the three reads that say when people are busy, as one object. The booking pages use the public ones
 * (visit-times.ts); the reschedule page passes its own (reschedule-reader.ts), which go through our route so the
 * customer's own visit never blocks its own times. Nothing else about the Time step differs.
 */
export type AvailabilityReader = {
  therapistWindow: typeof fetchEngineTherapistWindow;
  branchWindow: typeof fetchEngineAvailabilityWindow;
  openTimes: typeof fetchEngineOpenAnyTimes;
};
