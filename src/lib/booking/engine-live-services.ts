import "server-only";
import type { Provider, Service } from "@/lib/providers";
import { readCancelCutoff, readRescheduleCutoff } from "./cancel-deadline";
import { branchBookability, weeklyHoursRows, type BranchHours, type WeeklyHoursRow } from "./engine-availability";
import { cheapestPrice, readBookableService } from "./engine-price";
import { servicesOfferedAtAnyBranch, type ServiceLink } from "./engine-service-scope";
import { BRANCH_SELECT, ORG_SELECT, toEngineBranch, toEngineOrg, toEngineService, type EngineBranch, type EngineSeed } from "./engine-shapes";
import { fetchJsonWithin } from "./fetch-json";
import { cacheNoteForAge, keepAlive, MAX_STALE_MS, type CacheNote } from "./swr";

/**
 * Live services + prices for an engine-connected provider, fetched server-side (`cache: "no-store"`
 * on every bookX read) and kept in memory per studio (ZMKT-41/53, see fetchLiveServices).
 *
 * Fails soft, always: short timeout + try/catch + defensive shape-checking. Returns null on any
 * failure, which the caller treats as "keep the seeded services" — a demo page must never error
 * or go blank because book-spa hiccuped.
 */
const TIMEOUT_MS = 2500;

type BranchRow = {
  id: string;
  name: string;
  open_time: string | null;
  close_time: string | null;
  excluded_service_categories: string[] | null;
  [column: string]: unknown;
};

/** One anon GET against PostgREST, failing soft to null. Same reads the drawer itself makes. */
async function restGet<T>(base: string, key: string, path: string): Promise<T | null> {
  try {
    return (await fetchJsonWithin(
      `${base}/rest/v1/${path}`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" },
      TIMEOUT_MS
    )) as T | null;
  } catch {
    return null;
  }
}

/**
 * What the studio page needs to agree with the drawer: per-branch hours, which branches can take
 * online bookings at all, and which services each branch offers. Reads exactly what the drawer
 * reads (branches, branch_working_hours, rooms, branch_service_links). A failed read leaves that
 * part null, and the caller then hides it rather than guess. ZMKT-191: `complete` is false when a read
 * failed; no organization or no branches is an answer (scope null, complete).
 */
async function fetchBranchScope(base: string, key: string, orgSlug: string) {
  // ZMKT-55: the same columns the browser reads (engine-shapes.ts), so the booking pages can start from them.
  const orgs = await restGet<{ id: string; industries: { enable_rooms: boolean | null } | { enable_rooms: boolean | null }[] | null; [column: string]: unknown }[]>(
    base,
    key,
    `organizations?slug=eq.${encodeURIComponent(orgSlug)}&is_active=eq.true&select=${ORG_SELECT}&limit=1`
  );
  if (!Array.isArray(orgs)) return { complete: false, scope: null };
  const org = orgs[0];
  if (!org) return { complete: true, scope: null };
  const industry = Array.isArray(org.industries) ? org.industries[0] : org.industries;
  const enableRooms = industry?.enable_rooms !== false;

  const branches = await restGet<BranchRow[]>(
    base,
    key,
    `branches?org_id=eq.${org.id}&is_active=eq.true&select=${BRANCH_SELECT},excluded_service_categories&order=name`
  );
  if (!Array.isArray(branches)) return { complete: false, scope: null };
  if (branches.length === 0) return { complete: true, scope: null };

  const ids = branches.map((b) => b.id).join(",");
  const [hourRows, roomRows] = await Promise.all([
    restGet<(WeeklyHoursRow & { branch_id: string })[]>(
      base,
      key,
      `branch_working_hours?branch_id=in.(${ids})&select=branch_id,day_of_week,start_time,end_time,is_day_off`
    ),
    restGet<{ branch_id: string }[]>(base, key, `rooms?branch_id=in.(${ids})&is_active=eq.true&select=branch_id`),
  ]);

  const perBranch = branches.map((b) => {
    const hours: BranchHours | null = hourRows
      ? {
          weekly: hourRows.filter((r) => r.branch_id === b.id),
          openTime: b.open_time,
          closeTime: b.close_time,
        }
      : null;
    const roomCount = roomRows ? roomRows.filter((r) => r.branch_id === b.id).length : null;
    const bookability = branchBookability({ hours, roomCount, enableRooms });
    return { branch: b, hours, roomCount, bookability, bookable: bookability.bookable };
  });
  return { complete: !!hourRows && !!roomRows, scope: { org: org as Record<string, unknown>, perBranch } };
}

export type LiveServices = {
  services: Service[];
  serviceCategories: string[];
  fromPrice: number;
  branchHours: NonNullable<Provider["branchHours"]> | null;
  /** ZMKT-141: each active branch as bookX has it (address, phone, Map link) with its hours (null if not read). null if branches weren't read. */
  branchDetails: { branch: EngineBranch; hours: BranchHours | null }[] | null;
  /** ZMKT-55: org, branches, services and links for the booking pages to start from; null if any part couldn't be read. */
  seed: EngineSeed | null;
  /** ZMKT-112: hours before the visit that online cancelling closes; null = off, or not read in time. */
  cancelCutoffHours: number | null;
  /** ZMKT-178: as bookX has it. Show it only where RESCHEDULE_ENABLED is on too. */
  rescheduleCutoffHours: number | null;
};

type BranchScope = NonNullable<Awaited<ReturnType<typeof fetchBranchScope>>["scope"]>;

/** The org-wide bookable list (rpc public_get_bookable_services), or null on any failure. ZMKT-185: [] is an answer (nothing bookable). */
async function fetchBookableServices(
  base: string,
  key: string,
  orgSlug: string
): Promise<{ services: Service[]; rows: Record<string, unknown>[] } | null> {
  try {
    const data = await fetchJsonWithin(
      `${base}/rest/v1/rpc/public_get_bookable_services`,
      {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_org_slug: orgSlug }),
        cache: "no-store",
      },
      TIMEOUT_MS
    );
    if (!Array.isArray(data)) return null;

    const rows = data as Record<string, unknown>[];
    const services = rows.map((row) => {
      const r = readBookableService(row);
      return {
        id: r.id,
        name: r.name,
        category: r.category,
        durations: [r.durationMinutes],
        price: r.price,
        description: r.description ?? "",
      };
    });
    return { services, rows };
  } catch {
    return null;
  }
}

/**
 * Every bookX read the page needs, as raw inputs to buildLiveServices. ZMKT-41: the reads run as two
 * chains (plus the cancel setting, which nobody waits for) side by side instead of one after another:
 *
 *   rpc public_get_bookable_services → branch_service_links (by service id, needs the rpc's ids)
 *   organizations → branches → branch_working_hours ∥ rooms
 *
 * so the wait is the longer chain, not the sum. The links stay keyed by service_id, exactly as
 * before: reading them by branch_id would drop links to inactive branches and wrongly treat those
 * services as unrestricted.
 *
 * This is the one place that talks to bookX. When public_get_marketplace_studio (one call, bookX
 * migration 475) is live, try it here first and fall back to these reads.
 */
async function readLiveServicesInputs(base: string, key: string, orgSlug: string, scopeToBranches: boolean) {
  const servicesP = fetchBookableServices(base, key, orgSlug);
  // ZMKT-112: never awaited. Whatever has arrived when the other reads are done is the answer.
  // Scope off = no connected studio page to show it on.
  let cancelCutoffHours: number | null = null;
  let rescheduleCutoffHours: number | null = null;
  let settingsAnswered = false;
  if (scopeToBranches) {
    fetchJsonWithin(
      `${base}/rest/v1/rpc/public_get_online_booking_settings`,
      {
        method: "POST",
        headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ p_org_slug: orgSlug }),
        cache: "no-store",
      },
      TIMEOUT_MS
    ).then((data) => {
      settingsAnswered = data !== null;
      cancelCutoffHours = readCancelCutoff(data);
      rescheduleCutoffHours = readRescheduleCutoff(data);
    }, () => {});
  }
  const scopeP = scopeToBranches ? fetchBranchScope(base, key, orgSlug) : Promise.resolve({ complete: true, scope: null });
  // We may return before awaiting it (rpc failed); a later throw must not go unhandled.
  scopeP.catch(() => {});
  const linksP = scopeToBranches
    ? servicesP.then((all) =>
        // Nothing to look up is an answer too: no links (ZMKT-185).
        !all
          ? null
          : all.services.length === 0
            ? []
            : restGet<ServiceLink[]>(
                base,
                key,
                `branch_service_links?service_id=in.(${all.services.map((s) => s.id).join(",")})&select=service_id,branch_id`
              )
      )
    : Promise.resolve(null);

  const read = await servicesP;
  if (!read) return null;
  const [{ complete: scopeComplete, scope }, links] = await Promise.all([scopeP, linksP]);
  const complete = scopeComplete && (!scopeToBranches || links !== null);
  return { allServices: read.services, rows: read.rows, scope, links, cancelCutoffHours, rescheduleCutoffHours, complete, settingsAnswered };
}

/** Pure: what the page shows, from the raw reads. */
function buildLiveServices(
  allServices: Service[],
  rows: Record<string, unknown>[],
  branchScope: BranchScope | null,
  links: ServiceLink[] | null,
  cancelCutoffHours: number | null,
  rescheduleCutoffHours: number | null
): LiveServices {
  const scope = branchScope?.perBranch ?? null;
  // Narrow to what the drawer would actually offer: services bookable at AT LEAST ONE branch
  // that can take online bookings (same narrowing rule as the drawer, shared module). The page
  // has no chosen branch, so it shows the union; the drawer narrows further once one is picked.
  // If the branches or their links can't be read, keep the org-wide list (never a blank page) and
  // hide the hours block instead of guessing. Both read and nothing offered: none are shown (ZMKT-185).
  // Only when the real-booking drawer is on; with the flag off the page behaves as it always did.
  let services = allServices;
  let branchHours: NonNullable<Provider["branchHours"]> | null = null;
  if (scope) {
    const pool = scope.some((b) => b.bookable) ? scope.filter((b) => b.bookable) : scope;
    const narrowed = servicesOfferedAtAnyBranch(
      allServices,
      pool.map((b) => ({ id: b.branch.id, excludedCategories: b.branch.excluded_service_categories ?? [] })),
      links
    );
    if (narrowed.length > 0 || links !== null) services = narrowed;
    if (scope.every((b) => b.hours)) {
      branchHours = scope.map((b) => ({ branch: b.branch.name, hours: weeklyHoursRows(b.hours as BranchHours) }));
    }
  }

  const serviceCategories = Array.from(new Set(services.map((s) => s.category)));
  // The same single charged price the drawer shows (engine-price.ts), never a tier range.
  const fromPrice = cheapestPrice(services.map((s) => s.price));

  const branchDetails = scope ? scope.map((b) => ({ branch: toEngineBranch(b.branch), hours: b.hours })) : null;

  return { services, serviceCategories, fromPrice, branchHours, branchDetails, seed: buildSeed(rows, branchScope, links), cancelCutoffHours, rescheduleCutoffHours };
}

/**
 * ZMKT-55: the booking pages' starting data, from the same reads (no extra bookX call). Only when
 * the branches AND the links were read: without the links a branch could be shown another branch's
 * services, so the pages read from the browser instead. No links at all ([]) is a real answer.
 */
function buildSeed(rows: Record<string, unknown>[], scope: BranchScope | null, links: ServiceLink[] | null): EngineSeed | null {
  if (!scope || links === null) return null;
  return {
    org: toEngineOrg(scope.org),
    branches: scope.perBranch.map((b) => toEngineBranch(b.branch)),
    excludedByBranch: Object.fromEntries(scope.perBranch.map((b) => [b.branch.id, b.branch.excluded_service_categories ?? []])),
    services: rows.map(toEngineService),
    links,
    branchInfo: branchInfoFor(scope.perBranch),
  };
}

/** ZMKT-59: only when every branch's hours AND rooms were read, so the browser never trusts a guess. */
function branchInfoFor(perBranch: BranchScope["perBranch"]): EngineSeed["branchInfo"] {
  if (!perBranch.every((b) => b.hours && b.roomCount !== null)) return null;
  // The same shape the browser's fetchEngineBranchHours returns (its rows carry no branch_id).
  return Object.fromEntries(
    perBranch.map(({ branch, hours, bookability }) => {
      const h = hours as BranchHours;
      const weekly = h.weekly.map(({ day_of_week, start_time, end_time, is_day_off }) => ({ day_of_week, start_time, end_time, is_day_off }));
      return [branch.id, { hours: { ...h, weekly }, bookability }];
    })
  );
}

type LiveRead = { value: LiveServices; complete: boolean; settingsAnswered: boolean };

async function readLiveServices(orgSlug: string, scopeToBranches: boolean): Promise<LiveRead | null> {
  const base = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_URL;
  const key = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY;
  if (!base || !key) return null;
  try {
    const inputs = await readLiveServicesInputs(base, key, orgSlug, scopeToBranches);
    if (!inputs) return null;
    const value = buildLiveServices(inputs.allServices, inputs.rows, inputs.scope, inputs.links, inputs.cancelCutoffHours, inputs.rescheduleCutoffHours);
    return { value, complete: inputs.complete, settingsAnswered: inputs.settingsAnswered };
  } catch {
    return null;
  }
}

/**
 * ZMKT-41: a successful read is kept per studio (and per scope flag), so a busy studio page doesn't
 * wait on bookX every view. Only successes are kept: a failed read (null) is asked again next time.
 * Availability and slots are never cached here (engine-availability / engine-data). Callers get
 * their own copy, so writing it onto a provider can't change what's cached.
 *
 * ZMKT-53 stale-while-revalidate (swr.ts): under 60s old the copy is served as is. Between 60s and
 * 5 minutes it is served at once and ONE background read refreshes it, so a visitor never waits on
 * bookX (in Seoul, 1–2s) for a copy that young. Older, or nothing cached: wait for a fresh read.
 * A refresh that fails (null or throws) leaves the good copy alone. Concurrent reads of one key
 * share one bookX call. A price change in bookX shows on the next view after the refresh lands.
 *
 * ZMKT-191: a half-finished read (`complete` false) never replaces a complete copy still young enough
 * to serve. With none, it is kept with `at: 0`: the next fetch is a "miss", search can still peek it.
 * A settings read that didn't answer keeps the hours of one that did in the last 5 minutes (`settingsAt`).
 */
const MAX_CACHED = 200;
// On globalThis, not module scope: the warm-up (instrumentation.ts) is bundled apart from the
// pages, and both must read and fill the same cache.
const store = ((globalThis as { __zmktLiveServices?: unknown }).__zmktLiveServices ??= {
  cache: new Map(),
  inFlight: new Map(),
}) as { cache: Map<string, { at: number; settingsAt: number; value: LiveServices }>; inFlight: Map<string, Promise<LiveServices | null>> };
const { cache, inFlight } = store;

const cacheKey = (orgSlug: string, scopeToBranches: boolean) => `${orgSlug}|${scopeToBranches ? "scoped" : "all"}`;

/** For tests only. */
export function resetLiveServicesCache() {
  cache.clear();
  inFlight.clear();
}

/** One bookX read for this key, shared by everyone who asks while it runs. Never rejects. */
function refresh(k: string, orgSlug: string, scopeToBranches: boolean): Promise<LiveServices | null> {
  const running = inFlight.get(k);
  if (running) return running;
  const p = (async () => {
    try {
      const read = await readLiveServices(orgSlug, scopeToBranches);
      if (!read) return null;
      const { value, complete, settingsAnswered } = read;
      const now = Date.now();
      const old = cache.get(k);
      // A half-finished copy has `at: 0`, so anything not a "miss" here is a complete one.
      if (!complete && old && cacheNoteForAge(now - old.at) !== "miss") {
        if (settingsAnswered) {
          const { cancelCutoffHours, rescheduleCutoffHours } = value;
          old.value = { ...old.value, cancelCutoffHours, rescheduleCutoffHours };
          old.settingsAt = now;
        }
        return old.value;
      }
      let settingsAt = settingsAnswered ? now : 0;
      if (!settingsAnswered && old && now - old.settingsAt < MAX_STALE_MS) {
        value.cancelCutoffHours = old.value.cancelCutoffHours;
        value.rescheduleCutoffHours = old.value.rescheduleCutoffHours;
        settingsAt = old.settingsAt;
      }
      if (cache.size >= MAX_CACHED) cache.clear();
      cache.set(k, { at: complete ? now : 0, settingsAt, value });
      return value;
    } catch {
      return null;
    } finally {
      inFlight.delete(k);
    }
  })();
  inFlight.set(k, p);
  return p;
}

/**
 * Read bookX now for this studio and refresh the cache (the warm-up, ZMKT-53). Same read and same
 * in-flight dedupe as a page; a failed read keeps the good copy. Returns a copy. Never rejects.
 */
export function refreshLiveServices(orgSlug: string, options: { scopeToBranches?: boolean } = {}): Promise<LiveServices | null> {
  const scopeToBranches = !!options.scopeToBranches;
  return refresh(cacheKey(orgSlug, scopeToBranches), orgSlug, scopeToBranches).then((v) => (v ? structuredClone(v) : null));
}

/** "hit" | "stale" | "miss": how fetchLiveServices would answer right now. Read-only; for the [timing] log. */
export function liveServicesCacheState(
  orgSlug: string | null | undefined,
  options: { scopeToBranches?: boolean } = {}
): CacheNote {
  if (!orgSlug) return "miss";
  const hit = cache.get(cacheKey(orgSlug, !!options.scopeToBranches));
  return hit ? cacheNoteForAge(Date.now() - hit.at) : "miss";
}

export async function fetchLiveServices(
  orgSlug: string,
  options: { scopeToBranches?: boolean } = {}
): Promise<LiveServices | null> {
  const scopeToBranches = !!options.scopeToBranches;
  const k = cacheKey(orgSlug, scopeToBranches);
  const hit = cache.get(k);
  const note = hit ? cacheNoteForAge(Date.now() - hit.at) : "miss";
  if (hit && note === "hit") return structuredClone(hit.value);
  if (hit && note === "stale") {
    keepAlive(refresh(k, orgSlug, scopeToBranches));
    return structuredClone(hit.value);
  }
  const value = await refresh(k, orgSlug, scopeToBranches);
  return value ? structuredClone(value) : null;
}

/**
 * ZMKT-175: the copy in memory at any age, or null. Search runs on every page, cached ones included, so this
 * must never start a bookX read: a no-store fetch, even one nobody awaits, makes Next render that page on every
 * visit. The warm-up (warm-live-cache.ts) and the studio pages keep the copy fresh.
 */
export function peekLiveServices(orgSlug: string, options: { scopeToBranches?: boolean } = {}): LiveServices | null {
  const hit = cache.get(cacheKey(orgSlug, !!options.scopeToBranches));
  return hit ? structuredClone(hit.value) : null;
}
