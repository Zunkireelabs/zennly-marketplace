import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RescheduleFlow } from "@/components/account/reschedule/reschedule-flow";
import { isEngineActive } from "@/lib/booking/engine-flag";
import { applyLive, loadLiveServices } from "@/lib/booking/load-provider";
import { getProvider } from "@/lib/providers-data";

export const metadata: Metadata = { title: "Reschedule | Zennly" };

/**
 * ZMKT-125: move one of the customer's own bookings. The studio comes from ?studio=, like the studio page's own
 * slug. The booking itself is found in the account's studio history on the client (it is the signed-in customer's own
 * data); this only loads the studio's live services, so prices and the Time step start with what the booking pages have.
 * Gated on the same RESCHEDULE_ENABLED switch as the Appointments card (account layout): off, there is no page (404), so a
 * typed or old link can't open a move that nothing behind it can do yet.
 */
export default async function Page({ params, searchParams }: PageProps<"/account/appointments/reschedule/[bookingNumber]">) {
  if (process.env.RESCHEDULE_ENABLED !== "on") notFound();
  const { bookingNumber } = await params;
  const { studio } = await searchParams;
  const slug = typeof studio === "string" ? studio : "";
  const provider = slug ? await getProvider(slug) : undefined;
  if (!provider || !isEngineActive(provider.engineProviderId)) return <RescheduleFlow slug={slug} bookingNumber={decodeURIComponent(bookingNumber)} provider={null} seed={null} />;
  const live = await loadLiveServices(provider).catch(() => null);
  applyLive(provider, live);
  return <RescheduleFlow slug={slug} bookingNumber={decodeURIComponent(bookingNumber)} provider={provider} seed={live?.seed ?? null} />;
}
