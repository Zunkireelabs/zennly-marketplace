import "server-only";
import type { LiveServices } from "./booking/engine-live-services";
import { servicesForBranch } from "./booking/engine-shapes";
import { liveInMemory } from "./booking/load-provider";
import { norm } from "./fold";
import { getProviders } from "./providers-data";
import { isSearchable, type Provider, type Service } from "./providers";
import { compareByRating } from "./rating";
import { understand, type EngineStudio } from "./search-engine";
import { studioBranches } from "./studio-branches";

export type SearchQuery = {
  /** City or "City, ST". Empty means everywhere. */
  where: string;
  /** Treatment, category or studio name. Empty means anything. */
  what: string;
  /** Picked date (YYYY-MM-DD) and time label. Carried through for display; availability comes with the booking engine. */
  date: string;
  time: string;
};

export type SearchResult = {
  slug: string;
  name: string;
  city: string;
  region: string;
  modality: string;
  modalities: string[];
  rating: number;
  reviewCount: number;
  image: string;
  isNew: boolean;
  fromPrice: number;
  engineProviderId?: string;
  blurb: string;
  lat?: number;
  lng?: number;
};

export { norm };

/** Every word the person typed must appear somewhere in the haystack. */
export const matches = (haystack: string, needle: string) => {
  const n = norm(needle);
  if (!n) return true;
  const h = norm(haystack);
  return n.split(" ").every((t) => h.includes(t));
};

function toResult(p: Provider): SearchResult {
  return {
    slug: p.slug,
    name: p.name,
    city: p.city,
    region: p.region,
    modality: p.modality,
    modalities: p.modalities,
    rating: p.rating,
    reviewCount: p.reviewCount,
    image: p.image,
    isNew: p.isNew,
    fromPrice: p.fromPrice,
    engineProviderId: p.engineProviderId,
    blurb: p.intro[0] ?? "",
    lat: p.lat,
    lng: p.lng,
  };
}

/** Also `areas` and `address`: a studio with outlets across several neighbourhoods should answer to any of them,
 *  and addresses already carry areas nothing else indexes (Quiet Practice Yoga sits on "Thamel Marg, Thamel"
 *  with no `areas` of its own). */
export const placeText = (p: Provider) => `${p.city} ${p.region} ${p.location} ${(p.areas ?? []).join(" ")} ${p.address}`;

/**
 * ZMKT-198: a studio and its bookX copy, as the search engine reads them. Website and app both use this.
 * `services` is what the caller may offer. Always at least one branch, or a place search would drop the studio.
 */
export function engineStudio(p: Provider, live: LiveServices | null, services: Service[]) {
  const listed = studioBranches[p.slug] ?? [];
  const { seed, branchDetails: details } = live ?? {};
  const branches: (EngineStudio<Service>["branches"][number] & { id?: string })[] = details?.length
    ? details.map(({ branch }) => {
        // bookX sends no city. One not listed here gets the studio's only when it is the only branch.
        const city = listed.find((b) => b.id === branch.id)?.city ?? (details.length === 1 ? p.city : "");
        const offered = seed && new Set(servicesForBranch(seed, branch.id).map((s) => s.id));
        return {
          id: branch.id,
          place: `${branch.name} ${city} ${branch.address ?? ""}`,
          services: offered ? services.filter((s) => offered.has(s.id)) : null,
        };
      })
    : [placeText(p), ...listed.map((b) => `${b.name} ${b.city}`)].map((place) => ({ place, services: null }));
  return {
    provider: p,
    live,
    name: p.name,
    rating: p.rating,
    reviewCount: p.reviewCount,
    modalities: [p.modality, ...p.modalities],
    areas: p.areas ?? [],
    services,
    branches,
  };
}

/**
 * Studios for Where and What. No words: by Where, best-rated first. With words the search engine decides and
 * orders; a place typed among them wins over Where, and `elsewhere` is filled when nobody there offers it.
 */
export async function searchStudios(q: Pick<SearchQuery, "where" | "what">) {
  const studios = (await getProviders())
    .map((stored) => {
      const { provider: p, live } = liveInMemory(stored);
      return engineStudio(p, live, p.services.filter(isSearchable));
    })
    .sort(compareByRating);
  const inWhere = (s: (typeof studios)[number]) => matches(placeText(s.provider), q.where);
  const results = (list: typeof studios) => list.map((s) => toResult(s.provider));

  if (!q.what.trim()) {
    return { results: results(studios.filter(inWhere)), elsewhere: [], label: null, area: null, changed: false };
  }
  const found = understand(q.what, studios);
  const matched = found.matches.map((m) => m.studio);
  return {
    results: results(found.area ? matched : matched.filter(inWhere)),
    elsewhere: results(found.elsewhere.map((m) => m.studio)),
    label: found.label,
    area: found.area,
    changed: found.changed,
  };
}
