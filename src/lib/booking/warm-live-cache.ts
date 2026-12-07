import "server-only";
import { prisma } from "@/lib/prisma";
import { engineBookingEnabled } from "./engine-flag";
import { refreshLiveServices } from "./engine-live-services";
import { refreshStudioStatus } from "./studio-status";

/**
 * ZMKT-53 warm-up: every 4 minutes the server refreshes each connected studio's live services and
 * status, so the cached copy never passes the 5-minute stale limit (swr.ts) and is warm right after
 * a deploy. A quiet studio's first visitor then never waits on bookX.
 *
 * Goes through the pages' own refresh functions (same bookX reads, same in-flight dedupe, same
 * rules: a failed read never replaces a good copy, an "error" status never overwrites). Studios are
 * done one after another, not all at once. Load: ~7 bookX calls per studio per pass.
 *
 * Switch: WARM_LIVE_CACHE=on|off. Unset or empty means on in production (`next start`), off in dev
 * and tests. In prod it comes from the repo variable PROD_WARM_LIVE_CACHE via deploy.yml (unset = on).
 * Started once per server process from src/instrumentation.ts.
 */
export const WARM_INTERVAL_MS = 4 * 60_000;
export const WARM_START_DELAY_MS = 5_000;

export function warmEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NEXT_PHASE === "phase-production-build") return false; // never during `next build`
  if (env.WARM_LIVE_CACHE === "on") return true;
  if (env.WARM_LIVE_CACHE === "off") return false;
  return env.NODE_ENV === "production";
}

export type WarmDeps = {
  listStudios: () => Promise<string[]>;
  refreshServices: (orgSlug: string) => Promise<unknown>;
  refreshStatus: (orgSlug: string) => Promise<{ status: string }>;
  log: (line: string) => void;
};

/** Connected studios: the same rule providers-data.ts uses (a bookX link; demos have none). */
async function listConnectedStudios(): Promise<string[]> {
  if (!prisma) return [];
  const rows = await prisma.provider.findMany({
    where: { engineProviderId: { not: null } },
    select: { engineProviderId: true },
    orderBy: { slug: "asc" },
  });
  return rows.map((r) => r.engineProviderId).filter((id): id is string => !!id);
}

const defaultDeps: WarmDeps = {
  listStudios: listConnectedStudios,
  refreshServices: (orgSlug) => refreshLiveServices(orgSlug, { scopeToBranches: engineBookingEnabled() }),
  refreshStatus: refreshStudioStatus,
  log: (line) => console.log(line),
};

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One pass over every connected studio, one at a time. Never throws. */
export async function warmPass(deps: WarmDeps = defaultDeps): Promise<{ studios: number; ok: number; failed: number }> {
  const t0 = Date.now();
  let studios: string[] = [];
  let ok = 0;
  let failed = 0;
  try {
    studios = await deps.listStudios();
  } catch (e) {
    deps.log(`[warm] could not list studios: ${msg(e)}`);
  }
  for (const orgSlug of studios) {
    try {
      const services = await deps.refreshServices(orgSlug);
      const status = await deps.refreshStatus(orgSlug);
      if (services && status.status !== "error") ok++;
      else failed++;
    } catch (e) {
      failed++;
      deps.log(`[warm] ${orgSlug} failed: ${msg(e)}`);
    }
  }
  deps.log(`[warm] studios=${studios.length} ok=${ok} failed=${failed} ms=${Date.now() - t0}`);
  return { studios: studios.length, ok, failed };
}

/** Run a pass unless the last one is still going (then this tick is skipped). */
export function makeTicker(deps: WarmDeps = defaultDeps): () => Promise<void> {
  let running = false;
  return async () => {
    if (running) return;
    running = true;
    try {
      await warmPass(deps);
    } catch {
      // warmPass never throws; this is belt and braces so nothing escapes the timer.
    } finally {
      running = false;
    }
  };
}

const started = globalThis as { __zmktWarmStarted?: boolean };

/** Start the warm-up once per process (hot reload and a second register() call are no-ops). */
export function startLiveCacheWarmer(deps: WarmDeps = defaultDeps, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!warmEnabled(env) || started.__zmktWarmStarted) return false;
  started.__zmktWarmStarted = true;
  const tick = makeTicker(deps);
  setTimeout(() => void tick(), WARM_START_DELAY_MS).unref?.();
  setInterval(() => void tick(), WARM_INTERVAL_MS).unref?.();
  return true;
}

/** For tests only. */
export function resetWarmerStarted() {
  started.__zmktWarmStarted = false;
}
