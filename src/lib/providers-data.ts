import "server-only";
import type { Provider as ProviderRow } from "@/generated/prisma/client";
import type { Provider } from "./providers";
import { prisma } from "./prisma";
import { seedProviders } from "./providers-seed";
import { realProviders } from "./providers-real";
import { showDemoStudios, visibleProviders } from "./booking/demo-studios";
import { compareByRating } from "./rating";

/**
 * Server-side provider reads. Source of truth is the `providers` table (prisma/schema.prisma).
 * Until DATABASE_URL is set, falls back to the placeholder generator so local dev keeps working.
 */

// Studios whose photos and hours are maintained in providers-real.ts: the database row still holds the old ones.
const PHOTOS_AND_HOURS_FROM_CODE = new Set(["nuad-thai-spa"]);

function toProvider(r: ProviderRow): Provider {
  const code = PHOTOS_AND_HOURS_FROM_CODE.has(r.slug) ? realProviders.find((p) => p.slug === r.slug) : undefined;
  return {
    slug: r.slug,
    name: r.name,
    city: r.city,
    region: r.region,
    location: r.location,
    areas: r.areas,
    modality: r.modality,
    modalities: r.modalities,
    rating: r.rating,
    reviewCount: r.reviewCount,
    isNew: r.isNew,
    isRecommended: r.isRecommended,
    tone: r.tone,
    image: r.image,
    gallery: code?.gallery ?? r.gallery,
    tour: (r.tour as Provider["tour"] | null) ?? undefined,
    intro: r.intro,
    greatFor: r.greatFor,
    features: r.features as Provider["features"],
    serviceCategories: r.serviceCategories,
    services: r.services as Provider["services"],
    included: r.included,
    addOns: r.addOns as Provider["addOns"],
    amenities: r.amenities,
    address: r.address,
    hours: code?.hours ?? (r.hours as Provider["hours"]),
    nearby: r.nearby as Provider["nearby"],
    reviewSummary: r.reviewSummary,
    reviews: r.reviews as Provider["reviews"],
    fromPrice: r.fromPrice,
    lat: r.lat ?? undefined,
    lng: r.lng ?? undefined,
    engineProviderId: r.engineProviderId ?? undefined,
  };
}

export async function getProviders(): Promise<Provider[]> {
  if (!prisma) {
    console.warn("[providers] DATABASE_URL not set, using placeholder data.");
    return visibleProviders(seedProviders);
  }
  const rows = await prisma.provider.findMany({ orderBy: { name: "asc" } });
  // Demo listings (no bookX link) are hidden unless NEXT_PUBLIC_SHOW_DEMO_STUDIOS=on. Every
  // listing, search, rail, collection and sitemap reads through here, so this is the one place.
  return visibleProviders(rows.map(toProvider));
}

export async function getProvider(slug: string): Promise<Provider | undefined> {
  // A hidden demo studio answers "not found" on its direct URL too (the page shows a 404).
  if (!prisma) return visibleProviders(seedProviders).find((p) => p.slug === slug);
  const row = await prisma.provider.findUnique({ where: { slug } });
  if (!row) return undefined;
  if (!row.engineProviderId && !showDemoStudios()) return undefined;
  return toProvider(row);
}

/** Other providers ranked by shared modality first, then same city, then rating. */
export async function getRelatedProviders(provider: Provider, limit = 6): Promise<Provider[]> {
  const all = await getProviders();
  return all
    .filter((p) => p.slug !== provider.slug)
    .map((p) => ({
      p,
      score:
        (p.modality === provider.modality ? 4 : 0) +
        (p.modalities.some((m) => provider.modalities.includes(m)) ? 2 : 0) +
        (p.city === provider.city ? 1 : 0),
    }))
    .sort((a, b) => b.score - a.score || compareByRating(a.p, b.p))
    .slice(0, limit)
    .map(({ p }) => p);
}
