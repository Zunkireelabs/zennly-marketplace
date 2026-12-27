import "server-only";
import { withLiveInMemory } from "./booking/load-provider";
import { fold } from "./fold";
import { getProviders } from "./providers-data";
import { isSearchable, type Provider } from "./providers";
import { compareByRating } from "./rating";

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

/** Words of any script, one space apart. \p{M} keeps vowel signs (the ा in मसाज). */
export const norm = (s: string) => fold(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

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

/** Its service names, and its categories except those holding only vouchers or unpriced services. */
function servicesText(p: Provider): string {
  const offered = p.services.filter(isSearchable);
  const inCategory = (list: Provider["services"], c: string) => list.some((s) => s.category === c);
  const categories = p.serviceCategories.filter((c) => inCategory(offered, c) || !inCategory(p.services, c));
  return [...categories, ...offered.map((s) => s.name)].join(" ");
}

/** Studios matching Where and What, best-rated first. */
export async function searchStudios(q: Pick<SearchQuery, "where" | "what">): Promise<SearchResult[]> {
  const all = (await getProviders()).map(withLiveInMemory);
  return all
    .filter((p) => matches(placeText(p), q.where))
    .filter((p) =>
      matches([p.name, p.modality, ...p.modalities, servicesText(p)].join(" "), q.what)
    )
    .sort(compareByRating)
    .map(toResult);
}
