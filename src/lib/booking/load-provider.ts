import "server-only";
import type { Provider } from "@/lib/providers";
import { initialBranch } from "./engine-branches";
import { engineBookingEnabled } from "./engine-flag";
import { fetchLiveServices, liveServicesCacheState, peekLiveServices, type LiveServices } from "./engine-live-services";
import type { CacheNote } from "./swr";

/**
 * Live services/prices for connected providers only. Shared by the studio page and the booking
 * pages, so both always show the same services and prices. Unconnected providers never reach
 * the engine.
 *
 * Read and write are separate (ZMKT-41) so a page can start the read while it is still asking
 * bookX whether the studio is live, then write it onto the provider only if it is.
 */
export async function loadLiveServices(provider: Provider): Promise<LiveServices | null> {
  if (!provider.engineProviderId) return null;
  return fetchLiveServices(provider.engineProviderId, { scopeToBranches: engineBookingEnabled() });
}

/** Write a live read onto the provider in place. A failed read (null) keeps the seeded services. */
export function applyLive(provider: Provider, live: LiveServices | null): void {
  if (live) {
    provider.services = live.services;
    provider.serviceCategories = live.serviceCategories;
    provider.fromPrice = live.fromPrice;
    provider.branchHours = live.branchHours ?? undefined;
    // ZMKT-141: a one-branch studio's own Map link for Get directions; several branches keep the search.
    provider.branchMapsUrl = (live.branchDetails?.length === 1 && live.branchDetails[0].branch.mapsUrl) || undefined;
    // ZMKT-141: the same one branch's address replaces the marketplace copy; none in bookX keeps the stored one.
    if (live.branchDetails?.length === 1) provider.address = live.branchDetails[0].branch.address || provider.address;
    provider.cancelCutoffHours = live.cancelCutoffHours ?? undefined;
    provider.rescheduleCutoffHours = process.env.RESCHEDULE_ENABLED === "on" ? (live.rescheduleCutoffHours ?? undefined) : undefined;
    // ZMKT-58: same rule as /book's own redirect (exactly one active branch), from the same read.
    provider.bookBranchId = (live.seed && initialBranch(live.seed.branches)?.id) || undefined;
  }
}

/** ZMKT-175: the studio with the live services already in memory, else as stored, and that copy. Never waits for bookX. */
export function liveInMemory(provider: Provider): { provider: Provider; live: LiveServices | null } {
  if (!provider.engineProviderId) return { provider, live: null };
  const copy = { ...provider };
  const live = peekLiveServices(provider.engineProviderId, { scopeToBranches: engineBookingEnabled() });
  applyLive(copy, live);
  return { provider: copy, live };
}

export const withLiveInMemory = (provider: Provider): Provider => liveInMemory(provider).provider;

/** "hit" | "stale" | "miss" for the [timing] line: how loadLiveServices would answer from its cache now. */
export function liveServicesCacheNote(provider: Provider): CacheNote {
  return liveServicesCacheState(provider.engineProviderId, { scopeToBranches: engineBookingEnabled() });
}
