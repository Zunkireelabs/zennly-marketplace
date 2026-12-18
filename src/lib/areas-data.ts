import "server-only";
import type { Provider } from "./providers";
import { getProviders } from "./providers-data";
import { availabilityFor } from "./booking/availability";
import { applyLive, loadLiveServices } from "./booking/load-provider";
import { getProviderBookingStatus } from "./booking/studio-status";

/**
 * Providers with live prices, the way the studio page shows them. The database copy of a connected
 * studio holds only a few seeded services, so area pages built from it undercount and misprice.
 * A studio that is not live, or whose read fails, keeps its stored services.
 */
export async function getProvidersWithLiveServices(): Promise<Provider[]> {
  const all = await getProviders();
  await Promise.all(
    all.map(async (p) => {
      if (!p.engineProviderId) return;
      const status = await getProviderBookingStatus(p.engineProviderId, { allowStale: true }).catch(() => null);
      if (status && availabilityFor(p.engineProviderId, status).state === "live") applyLive(p, await loadLiveServices(p).catch(() => null));
    }),
  );
  return all;
}
