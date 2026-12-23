import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteNav } from "@/components/layout/site-nav";
import { Footer } from "@/components/layout/footer";
import { studioSummary } from "@/lib/seo/studio-summary";
import { studioTitle } from "@/lib/seo/studio-title";
import { getProvider, getRelatedProviders } from "@/lib/providers-data";
import { applyLive, liveServicesCacheNote, loadLiveServices } from "@/lib/booking/load-provider";
import { getProviderBookingStatus, studioStatusCacheState } from "@/lib/booking/studio-status";
import { startTiming } from "@/lib/timing";
import { availabilityFor } from "@/lib/booking/availability";
import { ProviderShell } from "@/components/provider/provider-shell";
import { ProviderHero } from "@/components/provider/hero";
import { StudioHeader } from "@/components/provider/studio-header";
import { BookingCard, MobileBookBar } from "@/components/provider/booking-card";
import { TabBar } from "@/components/provider/tab-bar";
import { ServicesSection } from "@/components/provider/services-section";
import { ReviewsSection } from "@/components/provider/reviews-section";
import { LookInside } from "@/components/provider/look-inside";
import { StudioHistory } from "@/components/provider/studio-history";
import {
  Amenities,
  Breadcrumb,
  Location,
  Overview,
  Policies,
} from "@/components/provider/sections";
import { RelatedProviders } from "@/components/provider/related-providers";
import { clampDescription } from "@/lib/seo/description";
import { sameAsLinks, studioBranches } from "@/lib/studio-branches";
import { StudioBranchLinks, StudioGuides } from "@/components/provider/studio-guides";

// Rendered on every request: whether a studio takes online bookings (bookX's live switch) must
// never be frozen into a cached page. The studio's data reads are cheap and the status check has
// its own 60s cache.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/providers/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const timing = startTiming("studio-meta", slug);
  const provider = await timing.time("getProvider", () => getProvider(slug)).finally(() => timing.flush());
  if (!provider) return {};
  // A one-area studio is searched for by its neighbourhood, so the title names it.
  const place = provider.areas?.length === 1 ? `${provider.areas[0]}, ${provider.city}` : provider.city;
  const title = studioTitle(provider.name, provider.modality, place);
  // Some studios have no intro yet: fall back to a plain sentence from facts we do hold, so the
  // search snippet is never empty.
  const description = clampDescription(provider.intro[0]?.trim() || studioSummary(provider));
  const path = `/providers/${provider.slug}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, title, description, images: provider.image ? [{ url: provider.image }] : undefined },
  };
}

export default async function ProviderPage({ params, searchParams }: PageProps<"/providers/[slug]">) {
  const { slug } = await params;
  const { branch } = await searchParams;
  const timing = startTiming("studio", slug);
  try {
    return await renderProviderPage(slug, timing, typeof branch === "string" ? branch : undefined);
  } finally {
    timing.flush();
  }
}

async function renderProviderPage(slug: string, timing: ReturnType<typeof startTiming>, branchSlug?: string) {
  const provider = await timing.time("getProvider", () => getProvider(slug));
  if (!provider) notFound();

  // Checked on every request (60s cache inside, served up to 5 min stale while it refreshes, ZMKT-53),
  // never frozen into a cached page: whether a studio takes online bookings changes when bookX switches it. Only a live studio's services are
  // shown from the booking engine. ZMKT-41: the services read starts alongside the status check
  // (both cached, see above), and is waited for and used only when the studio is live.
  const statusNote = studioStatusCacheState(provider.engineProviderId);
  const live = timing
    .time("liveServices", () => loadLiveServices(provider), liveServicesCacheNote(provider))
    .catch(() => null);
  const availability = availabilityFor(
    provider.engineProviderId,
    await timing.time("status", () => getProviderBookingStatus(provider.engineProviderId, { allowStale: true }), statusNote),
  );
  if (availability.state === "live") applyLive(provider, await live);
  // A home-page branch card links here with ?branch=<slug>: every Book button then opens that outlet's booking.
  const picked = studioBranches[slug]?.find((b) => b.slug === branchSlug)?.id;
  if (picked) provider.bookBranchId = picked;

  const related = await timing.time("related", () => getRelatedProviders(provider));

  const origin = process.env.NEXT_PUBLIC_SITE_URL || "https://zennly.io";
  // Facts only. No aggregateRating: our ratings come from third-party listings, and Google's rules
  // want review markup to describe reviews collected on the page's own site.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "HealthAndBeautyBusiness",
    "@id": `${origin}/providers/${provider.slug}#business`,
    name: provider.name,
    url: `${origin}/providers/${provider.slug}`,
    ...(sameAsLinks(provider.slug).length ? { sameAs: sameAsLinks(provider.slug) } : {}),
    ...(provider.image ? { image: provider.image.startsWith("http") ? provider.image : `${origin}${provider.image}` } : {}),
    address: {
      "@type": "PostalAddress",
      ...(provider.address ? { streetAddress: provider.address } : {}),
      addressLocality: provider.city,
      ...(provider.region ? { addressRegion: provider.region } : {}),
    },
    ...(provider.lat !== undefined && provider.lng !== undefined
      ? { geo: { "@type": "GeoCoordinates", latitude: provider.lat, longitude: provider.lng } }
      : {}),
    // Real studios only: the other listings are sample data and must not be described to search engines as offers.
    ...(provider.engineProviderId
      ? {
          ...(provider.areas?.length ? { areaServed: provider.areas } : {}),
          makesOffer: (provider.services ?? [])
            .filter((s) => s.price > 0)
            .map((s) => ({ "@type": "Offer", price: s.price, priceCurrency: "NPR", itemOffered: { "@type": "Service", name: s.name } })),
        }
      : {}),
  };

  return (
    <ProviderShell provider={provider} availability={availability}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <div className="relative flex min-h-full flex-col bg-background">
        {/* Phone and tablet: the studio header (Back, name, Menu). From lg: the site nav. */}
        <StudioHeader name={provider.name} />
        <div className="hidden lg:block">
          <SiteNav variant="solid" />
        </div>
        <main className="flex-1">
          {/* Desktop only: the breadcrumb sits between the nav and the photo grid. */}
          <div className="mx-auto hidden max-w-7xl px-6 pb-4 lg:block">
            <Breadcrumb provider={provider} />
          </div>
          <ProviderHero provider={provider} />

          {/* The sheet: everything after the photo is opaque and above it, so on a phone it slides up
              over the sticky photo (rounded top, overlapping the photo's last 24px). */}
          <div className="relative z-10 -mt-6 rounded-t-3xl bg-background pb-28 lg:mt-0 lg:rounded-none lg:pb-16">
            <div className="mx-auto max-w-7xl px-6 lg:pt-4">
              {/* The section tabs span both columns, so the booking card starts below their line. */}
              <TabBar />
              <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_380px]">
                <div className="min-w-0">
                  <Overview provider={provider} />
                  <StudioHistory provider={provider} />
                  <ServicesSection />
                  <LookInside />
                  <ReviewsSection provider={provider} />
                  <Amenities provider={provider} />
                  <Location provider={provider} />
                  <Policies provider={provider} />
                </div>

                {/* The card starts below the tab row, its top level with the studio name (Overview's
                    pt-8); when it sticks it clears the sticky tab row, whose height TabBar publishes
                    as --tabbar-h. */}
                <aside className="relative z-10 hidden pt-8 lg:block" aria-label="Book this studio">
                  <div className="sticky top-[calc(var(--tabbar-h,0px)+24px)]">
                    <BookingCard />
                  </div>
                </aside>
              </div>
            </div>

            <RelatedProviders related={related} />
            <StudioBranchLinks slug={provider.slug} name={provider.name} />
            <StudioGuides slug={provider.slug} name={provider.name} />
          </div>
        </main>
        <Footer />
      </div>
      <MobileBookBar />
    </ProviderShell>
  );
}
