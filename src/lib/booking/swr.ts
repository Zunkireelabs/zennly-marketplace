import "server-only";
import { after } from "next/server";

/**
 * ZMKT-53 stale-while-revalidate, shared by the live-services cache (engine-live-services.ts) and
 * the studio-status cache (studio-status.ts):
 *
 *   age < FRESH_MS                   "hit"    answer from the cache, ask nobody
 *   FRESH_MS ≤ age < MAX_STALE_MS    "stale"  answer from the cache now, refresh it in the background
 *   older, or nothing cached         "miss"   wait for a fresh read, as before
 */
export const FRESH_MS = 60_000;
export const MAX_STALE_MS = 5 * 60_000;

export type CacheNote = "hit" | "stale" | "miss";

export function cacheNoteForAge(ageMs: number): CacheNote {
  if (ageMs < FRESH_MS) return "hit";
  if (ageMs < MAX_STALE_MS) return "stale";
  return "miss";
}

/**
 * Let a background refresh that is already running finish even if the server is shutting down:
 * `next start` waits for pending `after()` work before it exits. Outside a request (tests, scripts)
 * `after` throws, and the promise simply runs on its own. The promise must never reject.
 */
export function keepAlive(work: Promise<unknown>): void {
  try {
    after(() => work);
  } catch {
    // Not inside a request: nothing to hand it to.
  }
}
