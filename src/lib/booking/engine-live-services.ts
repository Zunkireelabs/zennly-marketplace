import "server-only";
import type { Provider, Service } from "@/lib/providers";
import { branchBookability, weeklyHoursRows, type BranchHours, type WeeklyHoursRow } from "./engine-availability";
import { cheapestPrice, readBookableService } from "./engine-price";
import { servicesOfferedAtAnyBranch, type ServiceLink } from "./engine-service-scope";

/**
 * Live services + prices for an engine-connected provider, fetched server-side (`cache: "no-store"`
 * on every bookX read) and kept in memory for 60s per studio (ZMKT-41, see fetchLiveServices), so
 * a price change in book-spa shows up within a minute.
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
};

/** One anon GET against PostgREST, failing soft to null. Same reads the drawer itself makes. */
async function restGet<T>(base: string, key: string, path: string): Promise<T | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(`${base}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      cache: "no-store",
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * What the studio page needs to agree with the drawer: per-branch hours, which branches can take
 * online bookings at all, and which services each branch offers. Reads exactly what the drawer
 * reads (branches, branch_working_hours, rooms, branch_service_links). Any failed read returns
 * null for that part, and the caller then hides it rather than guess.
 */
async function fetchBranchScope(base: string, key: string, orgSlug: string) {
  const orgs = await restGet<{ id: string; industries: { enable_rooms: boolean | null } | { enable_rooms: boolean | null }[] | null }[]>(
    base,
    key,
    `organizations?slug=eq.${encodeURIComponent(orgSlug)}&is_active=eq.true&select=id,industries(enable_rooms)&limit=1`
  );
  const org = orgs?.[0];
  if (!org) return null;
  const industry = Array.isArray(org.industries) ? org.industries[0] : org.industries;
  const enableRooms = industry?.enable_rooms !== false;

  const branches = await restGet<BranchRow[]>(
    base,
    key,
    `branches?org_id=eq.${org.id}&is_active=eq.true&select=id,name,open_time,close_time,excluded_service_categories&order=name`
  );
  if (!branches || branches.length === 0) return null;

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
    return { branch: b, hours, bookable: branchBookability({ hours, roomCount, enableRooms }).bookable };
  });
  return perBranch;
}

export type LiveServices = {
  services: Service[];
  serviceCategories: string[];
  fromPrice: number;
  branchHours: NonNullable<Provider["branchHours"]> | null;
};

type BranchScope = NonNullable<Awaited<ReturnType<typeof fetchBranchScope>>>;

/** The org-wide bookable list (rpc public_get_bookable_services), or null on any failure. */
async function fetchBookableServices(base: string, key: string, orgSlug: string): Promise<Service[] | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(`${base}/rest/v1/rpc/public_get_bookable_services`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_org_slug: orgSlug }),
      cache: "no-store",
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;

    return data.map((row) => {
      const r = readBookableService(row as Record<string, unknown>);
      return {
        id: r.id,
        name: r.name,
        category: r.category,
        durations: [r.durationMinutes],
        price: r.price,
        description: r.description ?? "",
      };
    });
  } catch {
    return null;
  }
}

/**
 * Every bookX read the page needs, as raw inputs to buildLiveServices. ZMKT-41: the reads run as two
 * chains side by side instead of one after another:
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
  const scopeP = scopeToBranches ? fetchBranchScope(base, key, orgSlug) : Promise.resolve(null);
  // We may return before awaiting it (rpc failed); a later throw must not go unhandled.
  scopeP.catch(() => {});
  const linksP = scopeToBranches
    ? servicesP.then((all) =>
        all
          ? restGet<ServiceLink[]>(
              base,
              key,
              `branch_service_links?service_id=in.(${all.map((s) => s.id).join(",")})&select=service_id,branch_id`
            )
          : null
      )
    : Promise.resolve(null);

  const allServices = await servicesP;
  if (!allServices) return null;
  const [scope, links] = await Promise.all([scopeP, linksP]);
  return { allServices, scope, links };
}

/** Pure: what the page shows, from the raw reads. */
function buildLiveServices(allServices: Service[], scope: BranchScope | null, links: ServiceLink[] | null): LiveServices {
  // Narrow to what the drawer would actually offer: services bookable at AT LEAST ONE branch
  // that can take online bookings (same narrowing rule as the drawer, shared module). The page
  // has no chosen branch, so it shows the union; the drawer narrows further once one is picked.
  // If anything about branches can't be read, keep the org-wide list (never a blank page) and
  // hide the hours block instead of guessing.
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
    if (narrowed.length > 0) services = narrowed;
    if (scope.every((b) => b.hours)) {
      branchHours = scope.map((b) => ({ branch: b.branch.name, hours: weeklyHoursRows(b.hours as BranchHours) }));
    }
  }

  const serviceCategories = Array.from(new Set(services.map((s) => s.category)));
  // The same single charged price the drawer shows (engine-price.ts), never a tier range.
  const fromPrice = cheapestPrice(services.map((s) => s.price));

  return { services, serviceCategories, fromPrice, branchHours };
}

async function readLiveServices(orgSlug: string, scopeToBranches: boolean): Promise<LiveServices | null> {
  const base = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_URL;
  const key = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY;
  if (!base || !key) return null;
  try {
    const inputs = await readLiveServicesInputs(base, key, orgSlug, scopeToBranches);
    if (!inputs) return null;
    return buildLiveServices(inputs.allServices, inputs.scope, inputs.links);
  } catch {
    return null;
  }
}

/**
 * ZMKT-41: a successful read is kept for 60s per studio (and per scope flag), the same pattern as
 * studio-status.ts, so a busy studio page doesn't wait on bookX every view. A price change in
 * bookX shows within a minute. Only successes are kept: a failed read (null) is asked again next
 * time. Availability and slots are never cached here (engine-availability / engine-data).
 * Callers get their own copy, so writing it onto a provider can't change what's cached.
 */
const OK_TTL_MS = 60_000;
const MAX_CACHED = 200;
const cache = new Map<string, { at: number; value: LiveServices }>();

const cacheKey = (orgSlug: string, scopeToBranches: boolean) => `${orgSlug}|${scopeToBranches ? "scoped" : "all"}`;

/** For tests only. */
export function resetLiveServicesCache() {
  cache.clear();
}

/** Would fetchLiveServices answer from its cache right now? Read-only; only used by the ZMKT-41 timing log. */
export function isLiveServicesCached(orgSlug: string | null | undefined, options: { scopeToBranches?: boolean } = {}): boolean {
  if (!orgSlug) return false;
  const hit = cache.get(cacheKey(orgSlug, !!options.scopeToBranches));
  return !!hit && Date.now() - hit.at < OK_TTL_MS;
}

export async function fetchLiveServices(
  orgSlug: string,
  options: { scopeToBranches?: boolean } = {}
): Promise<LiveServices | null> {
  const scopeToBranches = !!options.scopeToBranches;
  const k = cacheKey(orgSlug, scopeToBranches);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < OK_TTL_MS) return structuredClone(hit.value);
  const value = await readLiveServices(orgSlug, scopeToBranches);
  if (!value) return null;
  if (cache.size >= MAX_CACHED) cache.clear();
  cache.set(k, { at: Date.now(), value });
  return structuredClone(value);
}
