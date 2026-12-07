import "server-only";
import type { Provider } from "@/lib/providers";
import { engineBookingEnabled } from "./engine-flag";
import { fetchLiveServices, isLiveServicesCached, type LiveServices } from "./engine-live-services";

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
  }
}

/** "hit" or "miss" for the [timing] line: would loadLiveServices answer from its 60s cache now? */
export function liveServicesCacheNote(provider: Provider): "hit" | "miss" {
  return isLiveServicesCached(provider.engineProviderId, { scopeToBranches: engineBookingEnabled() }) ? "hit" : "miss";
}
