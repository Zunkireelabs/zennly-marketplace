import "server-only";
import type { LiveServices } from "./booking/engine-live-services";
import { servicesForBranch } from "./booking/engine-shapes";
import { liveInMemory } from "./booking/load-provider";
import { norm } from "./fold";
import { getProviders } from "./providers-data";
import { isSearchable, type Provider, type Service } from "./providers";
import { compareByRating } from "./rating";
import { isIn, understand, type EngineStudio } from "./search-engine";
import { haversineKm } from "./search/near-me";
import { groupByLength, withoutStudioName } from "./service-groups";
import words from "./search-words.json";
import { listedBranch, studioBranches, type StudioBranch } from "./studio-branches";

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
  /** ZMKT-200. Services that match what was typed, one row per name. */
  services?: { name: string; minutes: number[]; price: number; from: boolean }[];
  /** The outlets in the searched place; for Elsewhere, those offering it, nearest first. */
  branches?: { name: string; city: string; km: number | null }[];
  /** Listed outlet to open the studio page at, when there is one to choose. */
  branch?: string;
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
  type Branch = EngineStudio<Service>["branches"][number] & { id?: string; name?: string; city?: string; listed?: StudioBranch };
  const branches: Branch[] = details?.length
    ? details.map(({ branch }) => {
        // bookX sends no city. One not listed here gets the studio's only when it is the only branch.
        const city = listed.find((b) => b.id === branch.id)?.city ?? (details.length === 1 ? p.city : "");
        const offered = seed && new Set(servicesForBranch(seed, branch.id).map((s) => s.id));
        return {
          id: branch.id,
          name: branch.name,
          city,
          listed: listedBranch(p.slug, branch.id, details.length),
          place: `${branch.name} ${city} ${branch.address ?? ""}`,
          services: offered ? services.filter((s) => offered.has(s.id)) : null,
        };
      })
    : [
        { place: placeText(p), services: null },
        ...listed.map((b) => ({ place: `${b.name} ${b.city}`, services: null, name: b.name, city: b.city, listed: b })),
      ];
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

type Studio = ReturnType<typeof engineStudio>;
type Branch = Studio["branches"][number];

const offers = (b: Branch, s: Service) => !b.services || b.services.includes(s);
const pinned = (b: Branch | undefined) => (b?.listed?.lat != null && b.listed.lng != null ? { lat: b.listed.lat, lng: b.listed.lng } : null);

/** Up to 3 rows: one per name, lengths together, "from" the cheapest. */
const rows = (studio: string, services: Service[]) =>
  groupByLength(services.map((s) => ({ ...s, name: withoutStudioName(s.name, s.category, studio) })))
    .slice(0, 3)
    .map(({ name, options }) => {
      const prices = options.flatMap((o) => (o.price === null ? [] : [o.price]));
      return {
        name,
        minutes: [...new Set(options.map((o) => o.minutes).filter((m) => m > 0))],
        price: Math.min(...prices),
        from: new Set(prices).size > 1,
      };
    });

/** A card for `branches` (the outlets to name, nearest or searched first): services there, its pin, its page. */
function card(s: Studio, matched: Service[], branches: (Branch & { km?: number | null })[], nearest: boolean, pin = true): SearchResult {
  const result = toResult(s.provider);
  // Elsewhere lists what the nearest outlet offers; a searched place, what any of its outlets does.
  const at = nearest ? branches.slice(0, 1) : branches;
  const services = at.length ? matched.filter((m) => at.some((b) => offers(b, m))) : matched;
  const branch = nearest || branches.length === 1 ? branches[0]?.listed?.slug : undefined;
  return {
    ...result,
    ...((pin && branches.map(pinned).find(Boolean)) || {}),
    ...(services.length && { services: rows(s.name, services) }),
    ...(branches.length && { branches: branches.map((b) => ({ name: b.name!, city: b.city ?? "", km: b.km ?? null })) }),
    ...(branch && { branch }),
  };
}

/** The outlets in that place that offer one of the services, or all there when none does. No place: every outlet offering one. */
function there(s: Studio, place: string, matched: Service[]) {
  if (!place && !matched.length) return [];
  const here = s.branches.filter((b) => b.name && (!place || isIn(b.place, place)));
  const offering = here.filter((b) => matched.some((m) => offers(b, m)));
  return offering.length ? offering : here;
}

/** Elsewhere: each outlet that offers it, with the straight line from the searched area's pin; nearest first. */
function away(s: Studio, area: string, matched: Service[]) {
  const from = Object.values(studioBranches)
    .flat()
    .find((b) => norm(b.name) === norm(area) && b.lat != null && b.lng != null);
  const km = (b: Branch) => {
    const to = pinned(b);
    return from && to ? haversineKm({ lat: from.lat!, lng: from.lng! }, to) : null;
  };
  return s.branches
    .filter((b) => b.name && (!matched.length || matched.some((m) => offers(b, m))))
    .map((b) => ({ ...b, km: km(b) }))
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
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
  // Where is "City, Region"; outlets are matched on the first part.
  const wherePlace = q.where.split(",")[0].trim();
  const results = (list: { studio: Studio; services: Service[] }[], place: string) =>
    list.map(({ studio, services }) => card(studio, services, there(studio, place, services), false, Boolean(place)));

  if (!q.what.trim()) {
    const listed = studios.filter(inWhere).map((studio) => ({ studio, services: [] }));
    return { results: results(listed, wherePlace), elsewhere: [], label: null, area: null, changed: false, byName: false };
  }
  let found = understand<Service, Studio>(q.what, studios);
  // A place picked in Where works like one typed after the words, when it is a place the engine knows.
  if (!found.area && wherePlace) {
    const there = understand<Service, Studio>(`${q.what} ${wherePlace}`, studios);
    if (there.area && norm(there.area) === norm(wherePlace)) found = there;
  }
  const matched = found.area ? found.matches : found.matches.filter((m) => inWhere(m.studio));
  const elsewhere = found.elsewhere
    .map((m) => card(m.studio, m.services, away(m.studio, found.area!, m.services), true))
    .sort((a, b) => (a.branches?.[0]?.km ?? Infinity) - (b.branches?.[0]?.km ?? Infinity));
  const plain = (s: string) => norm(s.replace(/['’]/g, ""));
  const { label } = found;
  // A studio's name, not a treatment: the page doesn't head itself "Nuad".
  const byName = Boolean(
    label && !words.treatments.some((t) => t.label === label) && studios.some((s) => plain(s.name).startsWith(plain(label))),
  );
  return {
    byName,
    results: results(matched, found.area ?? wherePlace),
    elsewhere,
    label: found.label,
    area: found.area,
    changed: found.changed,
  };
}
