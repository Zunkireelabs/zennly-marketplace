import { redirect } from "next/navigation";
import { LocationStep } from "@/components/booking/location-step";
import { bookUrl, parseBookParams } from "@/lib/booking/booking-route";
import { initialBranch } from "@/lib/booking/engine-branches";
import { isEngineActive } from "@/lib/booking/engine-flag";
import { loadLiveServices } from "@/lib/booking/load-provider";
import { getProvider } from "@/lib/providers-data";
import { getProviderBookingStatus, isBookable } from "@/lib/booking/studio-status";

/**
 * ① Location. ZMKT-55: a one-branch studio is sent straight to Services from the server, with its
 * branch (and any chosen service) in the URL, so the customer never waits on "Loading locations…"
 * and the steps don't start over after a jump in the browser. The read is the layout's own cached
 * one (same studio, same moment: no extra bookX call). Same rule as the browser's (exactly one
 * active branch); without the server's read, location-step.tsx still moves on by itself. Only for a
 * studio the layout lets through (engine on, live): the layout's own checks, both cached.
 */
export default async function Page({ params, searchParams }: PageProps<"/providers/[slug]/book">) {
  const { slug } = await params;
  const provider = await getProvider(slug);
  const open =
    !!provider &&
    isEngineActive(provider.engineProviderId) &&
    isBookable(await getProviderBookingStatus(provider.engineProviderId, { allowStale: true }));
  const live = open ? await loadLiveServices(provider).catch(() => null) : null;
  const only = live?.seed ? initialBranch(live.seed.branches) : null;
  if (only) {
    const sp = new URLSearchParams(Object.entries(await searchParams).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
    redirect(bookUrl(slug, "services", { branch: only.id, service: parseBookParams(sp).service }));
  }
  return <LocationStep />;
}
