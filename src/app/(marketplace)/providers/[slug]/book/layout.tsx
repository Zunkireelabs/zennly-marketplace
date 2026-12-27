import { SantaPeek } from "@/components/festive/scenes";
import { Snow } from "@/components/festive/snow";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { SiteNav } from "@/components/layout/site-nav";
import { Footer } from "@/components/layout/footer";
import { BookHero } from "@/components/booking/book-hero";
import { BookFlow } from "@/components/booking/flow";
import { isEngineActive } from "@/lib/booking/engine-flag";
import { applyLive, liveServicesCacheNote, loadLiveServices } from "@/lib/booking/load-provider";
import { startTiming } from "@/lib/timing";
import { getProvider } from "@/lib/providers-data";
import { getProviderBookingStatus, isBookable, studioStatusCacheState } from "@/lib/booking/studio-status";

export async function generateMetadata({ params }: LayoutProps<"/providers/[slug]/book">): Promise<Metadata> {
  const { slug } = await params;
  const timing = startTiming("book-meta", slug);
  const provider = await timing.time("getProvider", () => getProvider(slug)).finally(() => timing.flush());
  return { title: provider ? `Book ${provider.name} | Zennly` : "Book | Zennly", robots: { index: false } };
}

/**
 * The booking pages of a connected studio (ZNLY-338). A studio with no live booking system has no
 * booking pages: it keeps the demo drawer on its own page, so it is sent back there.
 */
export default async function BookLayout({ children, params }: LayoutProps<"/providers/[slug]/book">) {
  const { slug } = await params;
  const timing = startTiming("book", slug);
  try {
    const provider = await timing.time("getProvider", () => getProvider(slug));
    if (!provider) notFound();
    if (!isEngineActive(provider.engineProviderId)) redirect(`/providers/${slug}`);
    // Only a studio bookX says is live has booking pages. Not live, a demo, or a failed check all
    // go back to the studio page, which says why (ZNLY-346).
    // ZMKT-41: the services read starts alongside the status check, and is waited for only once
    // the studio is known to be live (a redirect doesn't wait for it).
    const statusNote = studioStatusCacheState(provider.engineProviderId);
    const live = timing
      .time("liveServices", () => loadLiveServices(provider), liveServicesCacheNote(provider))
      .catch(() => null);
    const status = await timing.time("status", () => getProviderBookingStatus(provider.engineProviderId, { allowStale: true }), statusNote);
    if (!isBookable(status)) redirect(`/providers/${slug}`);

    const liveServices = await live;
    applyLive(provider, liveServices);

    return (
      <div className="relative flex min-h-full flex-col bg-background">
        <SiteNav variant="solid" />
        <main className="flex-1">
          <BookHero provider={provider} />
          {/* Phones and tablets: Santa gets his own space under the header, so he covers no text. */}
          <div className="flex h-[72px] flex-col justify-end px-6 lg:hidden">
            <SantaPeek inGap />
          </div>
          {/* On desktop, wide screens only: narrower, he would lean over the studio name. */}
          <div className="hidden min-[1440px]:block">
            <SantaPeek />
          </div>
          <div className="mx-auto max-w-5xl px-6 py-8">
            {/* ZMKT-55: only reached for a live studio, so the seed is only ever handed to a live one. */}
            <BookFlow provider={provider} seed={liveServices?.seed ?? null} rescheduleEnabled={process.env.RESCHEDULE_ENABLED === "on"}>
              {children}
            </BookFlow>
          </div>
        </main>
        <Footer />
        <Snow />
      </div>
    );
  } finally {
    timing.flush();
  }
}
