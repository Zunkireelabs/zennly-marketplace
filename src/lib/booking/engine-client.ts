"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Read-only client against book-spa's own Supabase project — anon key only, never
 * service_role. Deliberately isolated from src/lib/supabase/ (the marketplace's own project):
 * different project, different keys, used only for book-spa's public_* RPCs and the handful of
 * anon-readable tables its own unauthenticated customer booking flow already relies on
 * (organizations, branches, rooms, manual_blocks). Never used for writes — there is no
 * create-booking path yet (docs/booking-migration-plan.md, Phase 1).
 */
let cached: SupabaseClient | null = null;

export function engineConfig(): { url: string; key: string } | null {
  const url = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_URL;
  const key = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY;
  return url && key ? { url, key } : null;
}

export function getEngineClient(): SupabaseClient | null {
  const config = engineConfig();
  if (!config) return null;
  if (!cached) {
    cached = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: engineFetch },
      // postgrest-js (2.117) retries GETs 3 more times after a network error (1s/2s/4s backoff),
      // which would multiply engineFetch's own retry: up to 8 requests over ~63s. engineFetch owns
      // the budget instead: 2 attempts, ~14s at worst.
      db: { retry: false },
    });
  }
  return cached;
}

/**
 * ZMKT-55: every browser read from bookX gets a deadline and one more try. Each attempt has
 * ENGINE_TIMEOUT_MS for the WHOLE answer, body included (supabase-js reads the body after fetch
 * resolves, so a stalled body would otherwise hang the page on "Loading…"). A network error or a
 * timeout is tried once more; an HTTP answer of any status is returned as it is, never retried;
 * a caller's own abort is passed through and never retried. All of these calls are reads.
 */
export const ENGINE_TIMEOUT_MS = 7_000;
const NULL_BODY = new Set([101, 204, 205, 304]);

async function attempt(input: RequestInfo | URL, init: RequestInit | undefined): Promise<Response> {
  const controller = new AbortController();
  const outer = init?.signal ?? null;
  const onAbort = () => controller.abort(outer?.reason);
  if (outer?.aborted) controller.abort(outer.reason);
  else outer?.addEventListener("abort", onAbort, { once: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`bookX read timed out after ${ENGINE_TIMEOUT_MS}ms`));
    }, ENGINE_TIMEOUT_MS);
  });
  const read = (async () => {
    const res = await fetch(input, { ...init, signal: controller.signal });
    const body = NULL_BODY.has(res.status) ? null : await res.text();
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers });
  })();
  try {
    return await Promise.race([read, deadline]);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", onAbort);
  }
}

export async function engineFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await attempt(input, init);
  } catch (e) {
    if (init?.signal?.aborted) throw e;
    return attempt(input, init);
  }
}
