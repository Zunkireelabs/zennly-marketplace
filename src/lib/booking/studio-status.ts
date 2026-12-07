import "server-only";
import { FRESH_MS, MAX_STALE_MS, keepAlive, type CacheNote } from "./swr";

/**
 * Is this studio live for online booking? bookX is the only one who knows (a studio goes live
 * when bookX flips it), so the marketplace asks, never stores the answer.
 *
 *   live       booking pages work as today
 *   not_live   bookX knows the studio but it isn't switched on: no booking pages
 *   not_found  no bookX link at all: a demo listing, no booking pages
 *   error      we couldn't find out: no booking pages, said honestly ("right now")
 *
 * Server-only: the shared secret never reaches a browser. Answers are kept for a short time so a
 * busy studio page doesn't hit bookX on every view; a failed check is kept even shorter so the
 * page recovers quickly once bookX is back.
 *
 * ZMKT-53: pages may opt in to stale-while-revalidate ({ allowStale: true }): a real answer (live /
 * not_live / not_found) between 60s and 5 minutes old is served at once while ONE background ask
 * refreshes it. A refresh that comes back "error" never replaces a real answer; not_live and
 * not_found are real answers and do. "error" itself is never served stale. The booking create API
 * stays strict (the default): nothing older than 60s, exactly as before.
 */

export type StudioStatusKind = "live" | "not_live" | "not_found" | "error";
export type StudioStatus = { status: StudioStatusKind; phone: string | null };

const OK_TTL_MS = FRESH_MS;
const ERROR_TTL_MS = 10_000;
const TIMEOUT_MS = 4_000;
const MAX_CACHED = 200;

type Entry = { at: number; ttl: number; value: StudioStatus };
// On globalThis, not module scope: the warm-up (instrumentation.ts) is bundled apart from the
// pages, and both must read and fill the same cache.
const store = ((globalThis as { __zmktStudioStatus?: unknown }).__zmktStudioStatus ??= {
  cache: new Map(),
  inFlight: new Map(),
}) as { cache: Map<string, Entry>; inFlight: Map<string, Promise<StudioStatus>> };
const { cache, inFlight } = store;

/** For tests only. */
export function resetStudioStatusCache() {
  cache.clear();
  inFlight.clear();
}

const FAILED: StudioStatus = { status: "error", phone: null };

async function ask(orgSlug: string): Promise<StudioStatus> {
  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_MARKETPLACE_SECRET;
  if (!functionsUrl || !secret) return FAILED;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const res = await fetch(`${functionsUrl}/marketplace-customer-lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ action: "status", org_slug: orgSlug }),
      cache: "no-store",
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));
    if (!res.ok) return FAILED;
    const json: unknown = await res.json().catch(() => null);
    if (!json || typeof json !== "object") return FAILED;
    const { status, phone } = json as { status?: unknown; phone?: unknown };
    if (status !== "live" && status !== "not_live" && status !== "not_found") return FAILED;
    return { status, phone: typeof phone === "string" && phone.trim() ? phone.trim() : null };
  } catch {
    return FAILED;
  }
}

const isFresh = (e: Entry) => Date.now() - e.at < e.ttl;
const canServeStale = (e: Entry) => e.value.status !== "error" && Date.now() - e.at < MAX_STALE_MS;

/** "hit" | "stale" | "miss": how getStudioStatus(…, { allowStale: true }) would answer right now. Read-only; for the [timing] log. */
export function studioStatusCacheState(orgSlug: string | null | undefined): CacheNote {
  if (!orgSlug) return "miss";
  const hit = cache.get(orgSlug);
  if (!hit) return "miss";
  if (isFresh(hit)) return "hit";
  return canServeStale(hit) ? "stale" : "miss";
}

/**
 * One ask to bookX for this studio, shared by everyone who asks while it runs. Never rejects.
 * A foreground ask stores whatever came back, "error" included (10s), exactly as before ZMKT-53.
 * A background refresh does not let "error" replace a real answer.
 */
function refresh(orgSlug: string, background: boolean): Promise<StudioStatus> {
  const running = inFlight.get(orgSlug);
  if (running) return running;
  const p = (async () => {
    try {
      const value = await ask(orgSlug);
      const prev = cache.get(orgSlug);
      const keepPrev = background && value.status === "error" && prev && prev.value.status !== "error";
      if (!keepPrev) {
        if (cache.size >= MAX_CACHED) cache.clear();
        cache.set(orgSlug, { at: Date.now(), ttl: value.status === "error" ? ERROR_TTL_MS : OK_TTL_MS, value });
      }
      return value;
    } catch {
      return FAILED;
    } finally {
      inFlight.delete(orgSlug);
    }
  })();
  inFlight.set(orgSlug, p);
  return p;
}

/**
 * Ask bookX now and refresh the cache (the warm-up, ZMKT-53). Background rules: an "error" never
 * replaces a real answer. Same in-flight dedupe as the pages. Never rejects.
 */
export function refreshStudioStatus(orgSlug: string): Promise<StudioStatus> {
  return refresh(orgSlug, true).then((s) => ({ ...s }));
}

export async function getStudioStatus(orgSlug: string, options: { allowStale?: boolean } = {}): Promise<StudioStatus> {
  const hit = cache.get(orgSlug);
  if (hit && isFresh(hit)) return { ...hit.value };
  if (hit && options.allowStale && canServeStale(hit)) {
    keepAlive(refresh(orgSlug, true));
    return { ...hit.value };
  }
  return { ...(await refresh(orgSlug, false)) };
}

/** A studio with no bookX link has nothing to ask: it is a demo. */
export async function getProviderBookingStatus(
  engineProviderId: string | null | undefined,
  options: { allowStale?: boolean } = {}
): Promise<StudioStatus> {
  if (!engineProviderId) return { status: "not_found", phone: null };
  return getStudioStatus(engineProviderId, options);
}

/** Booking pages and the create API work only for a live studio. */
export function isBookable(s: StudioStatus): boolean {
  return s.status === "live";
}
