/**
 * ZAPP-11: what the app's home, search, studio and team screens read. Services, prices and hours come only from a
 * live bookX read: when bookX doesn't answer they are left out and said to be, never taken from the stored copy.
 */
import "server-only";
import { isDemoListing } from "@/lib/booking/demo-studios";
import { getNepalToday, isDateInRanges, nepalClock, slotRangeForDate, weeklyHoursRows, type BranchHours } from "@/lib/booking/engine-availability";
import { fetchEngineClosedRanges, fetchEngineStaffByService, type ClosedRange, type EngineTherapist } from "@/lib/booking/engine-data";
import { readEngineCoupleServiceIds, readEngineOnlineBooking } from "@/lib/booking/engine-data";
import { isEngineActive } from "@/lib/booking/engine-flag";
import type { LiveServices } from "@/lib/booking/engine-live-services";
import { cheapestPrice } from "@/lib/booking/engine-price";
import { servicesForBranch } from "@/lib/booking/engine-shapes";
import { applyLive, loadLiveServices } from "@/lib/booking/load-provider";
import { getProviderBookingStatus, isBookable } from "@/lib/booking/studio-status";
import { getCollection, getCollectionTiles } from "@/lib/collections";
import { destinationsOf } from "@/lib/home-rails";
import type { Provider, Service } from "@/lib/providers";
import { getProvider, getProviders } from "@/lib/providers-data";
import { compareByRating, hasRating } from "@/lib/rating";
import { matches, placeText } from "@/lib/search";
import { studioSummary } from "@/lib/seo/studio-summary";
import { studioBranches } from "@/lib/studio-branches";
import { homeContent, type HomeTarget } from "./home-content";

/** The oldest app version these routes still serve. Raise it to make older apps ask for an update. */
export const MIN_APP_VERSION = "1.0.0";

export type AppResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: 404 | 503; code: "NOT_FOUND" | "UNAVAILABLE" };

const notFound = { ok: false, status: 404, code: "NOT_FOUND" } as const;
const unavailable = { ok: false, status: 503, code: "UNAVAILABLE" } as const;

export type AppStudio = { provider: Provider; live: LiveServices | null };

async function withLive(provider: Provider): Promise<AppStudio> {
  const live = await loadLiveServices(provider);
  // Only a real answer is written onto the studio: applyLive(provider, null) would keep the stored copy.
  if (live) applyLive(provider, live);
  return { provider, live };
}

/** Real studios only, whatever the website's demo switch says, best-rated first. */
export async function appStudios(): Promise<AppStudio[]> {
  const real = (await getProviders()).filter((p) => !isDemoListing(p)).sort(compareByRating);
  return Promise.all(real.map(withLive));
}

// shortcut: a voucher is known by its name or category (bookX has no flag); use the flag once ZMKT-148 adds one.
export const isVoucher = (s: Pick<Service, "name" | "category">) => /voucher/i.test(`${s.name} ${s.category}`);

const bookable = (live: LiveServices) => live.services.filter((s) => !isVoucher(s));

/** 0 in bookX means no price is set. */
const price = (value: number) => (value > 0 ? value : null);

const option = (s: Service) => ({ id: s.id, name: s.name, minutes: s.durations[0], price: price(s.price), description: s.description });

/** A length written in a name: "60 min", "(90 mins)", "- 1 hour". */
const LENGTH = /[([]?\s*\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?)\b\.?\s*[)\]]?/gi;

const withoutLength = (name: string) =>
  name.replace(LENGTH, " ").replace(/\s+/g, " ").replace(/^[\s\-–—|,:]+|[\s\-–—|,:]+$/g, "") || name;

/** One entry per category and name once the length is taken out. Names that differ in any other way stay apart. */
export function groupByLength(services: Service[]) {
  const groups = new Map<string, { name: string; category: string; options: ReturnType<typeof option>[] }>();
  for (const s of services) {
    const name = withoutLength(s.name);
    const key = JSON.stringify([s.category, name]);
    const group = groups.get(key) ?? { name, category: s.category, options: [] };
    group.options.push(option(s));
    groups.set(key, group);
  }
  return Array.from(groups.values(), (g) => ({ ...g, options: g.options.sort((a, b) => a.minutes - b.minutes) }));
}

/** Open at this moment in Nepal. null = the hours or the closed days aren't known. */
export function openNow(hours: BranchHours | null, closedRanges: ClosedRange[] | null, now = new Date()): boolean | null {
  if (!hours || !closedRanges) return null;
  const { date, minutes } = nepalClock(now);
  if (isDateInRanges(date, closedRanges)) return false;
  const range = slotRangeForDate(date, hours);
  if (range === "unconfigured") return null;
  return range !== "day-off" && minutes >= range.startMin && minutes < range.endMin;
}

async function branchOpenNow(id: string, hours: BranchHours | null): Promise<boolean | null> {
  const today = getNepalToday();
  return openNow(hours, await fetchEngineClosedRanges(id, today, today));
}

/** As the studio page shows it: no rating for a new studio or one with no reviews. */
function ratingOf(p: Provider) {
  const shown = !p.isNew && hasRating(p);
  return { rating: shown ? p.rating : null, reviewCount: shown ? p.reviewCount : null, isNew: p.isNew };
}

function card({ provider: p, live }: AppStudio) {
  return {
    slug: p.slug,
    name: p.name,
    city: p.city,
    region: p.region,
    location: p.location,
    areas: p.areas ?? [],
    modality: p.modality,
    modalities: p.modalities,
    image: p.image,
    lat: p.lat ?? null,
    lng: p.lng ?? null,
    ...ratingOf(p),
    fromPrice: live ? price(cheapestPrice(bookable(live).map((s) => s.price))) : null,
    live: live !== null,
  };
}

/** What search's "what" is matched against. */
const searchText = (p: Provider, services: Service[]) =>
  [p.name, p.modality, ...p.modalities, ...services.flatMap((s) => [s.category, s.name])].join(" ");

export async function appHome() {
  const studios = await appStudios();
  const real = new Set(studios.map((s) => s.provider.slug));
  const collections = await Promise.all(
    (await getCollectionTiles()).map(async (tile) => ({
      ...tile,
      studios: ((await getCollection(tile.slug))?.providers ?? []).map((p) => p.slug).filter((slug) => real.has(slug)),
    })),
  );
  const shown = collections.filter((c) => c.studios.length > 0);
  // A search counts as empty only when bookX has answered for every studio.
  const exists = (to: HomeTarget) => {
    if (to.type === "search") return studios.some(({ provider, live }) => !live || matches(searchText(provider, bookable(live)), to.what));
    if (to.type === "studio") return real.has(to.slug);
    if (to.type === "collection") return shown.some((c) => c.slug === to.slug);
    return true;
  };
  return {
    studios: studios.map(card),
    collections: shown,
    ...homeContent(exists),
    destinations: destinationsOf(studios.map((s) => s.provider)),
    minAppVersion: MIN_APP_VERSION,
  };
}

export async function appSearch({ where, what, openNow: onlyOpen }: { where: string; what: string; openNow: boolean }) {
  let incomplete = false;
  const found = await Promise.all(
    (await appStudios())
      .filter(({ provider }) => matches(placeText(provider), where))
      .map(async (studio) => {
        const { provider: p, live } = studio;
        const services = live ? bookable(live) : [];
        if (!live) incomplete = true;
        if (!matches(searchText(p, services), what)) return null;
        if (onlyOpen) {
          const open = await Promise.all((live?.branchDetails ?? []).map((d) => branchOpenNow(d.branch.id, d.hours)));
          if (!open.includes(true)) {
            if (!live?.branchDetails || open.includes(null)) incomplete = true;
            return null;
          }
        }
        // With no words typed, no service "matched".
        const matched = what.trim() ? services.filter((s) => matches(`${s.name} ${s.category}`, what)) : [];
        return { ...card(studio), services: matched.map((s) => ({ ...option(s), category: s.category })) };
      }),
  );
  return { studios: found.filter((s) => s !== null), incomplete };
}

/** A studio the app may show, with bookX's answer about it. Anything that can't be read is UNAVAILABLE. */
async function liveStudio(slug: string) {
  const provider = await getProvider(slug);
  if (!provider || isDemoListing(provider) || !isEngineActive(provider.engineProviderId)) return notFound;
  const [{ live }, status] = await Promise.all([
    withLive(provider),
    getProviderBookingStatus(provider.engineProviderId, { allowStale: true }),
  ]);
  // No seed = the branches or which services they offer couldn't be read.
  if (!live?.seed || !live.branchDetails || status.status === "error") return unavailable;
  return { ok: true, data: { provider, live, seed: live.seed, details: live.branchDetails, status } } as const;
}

/** ZAPP-15: a branch's map pin, matched by bookX id; a studio with one branch on both sides needs no id. Never guessed. */
export function branchPosition(slug: string, branchId: string, branchCount: number) {
  const listed = studioBranches[slug] ?? [];
  const only = branchCount === 1 && listed.length === 1 && !listed[0].id ? listed[0] : undefined;
  const pin = listed.find((b) => b.id === branchId) ?? only;
  return { lat: pin?.lat ?? null, lng: pin?.lng ?? null };
}

export async function appStudio(slug: string) {
  const found = await liveStudio(slug);
  if (!found.ok) return found;
  const { provider: p, live, seed, details, status } = found.data;
  const services = bookable(live);
  // ZAPP-15: how many may be picked together, and which are booked alone. Unread = the app can't know what to allow.
  const [online, couples] = await Promise.all([
    readEngineOnlineBooking(p.engineProviderId!),
    readEngineCoupleServiceIds(p.engineProviderId!),
  ]);
  if (!online || !couples) return unavailable;
  const alone = new Set([...couples, ...seed.services.filter((s) => s.isCombo).map((s) => s.id)]);
  const branches = await Promise.all(
    details.map(async ({ branch, hours }) => ({
      id: branch.id,
      name: branch.name,
      address: branch.address,
      phone: branch.phone,
      mapsUrl: branch.mapsUrl,
      ...branchPosition(p.slug, branch.id, details.length),
      hours: hours ? weeklyHoursRows(hours) : null,
      openNow: await branchOpenNow(branch.id, hours),
      serviceIds: servicesForBranch(seed, branch.id).map((s) => s.id).filter((id) => services.some((s) => s.id === id)),
    })),
  );
  return {
    ok: true,
    data: {
      studio: {
        ...card({ provider: p, live }),
        address: p.address,
        gallery: p.gallery,
        summary: studioSummary(p),
        intro: p.intro,
        greatFor: p.greatFor,
        features: p.features,
        amenities: p.amenities,
      },
      branches,
      maxServices: online.maxServices,
      services: groupByLength(services).map((g) => ({ ...g, options: g.options.map((o) => ({ ...o, bookedAlone: alone.has(o.id) })) })),
      vouchers: live.services.filter(isVoucher).map(option),
      cancelCutoffHours: live.cancelCutoffHours,
      online_booking: isBookable(status),
    },
  } as const;
}

/** What the professional step shows about a person. A rating only where the studio has turned it on. */
const person = (t: EngineTherapist, ratings: boolean) => ({
  id: t.id,
  name: t.name,
  position: t.position,
  photoUrl: t.photoUrl,
  experienceYears: t.experienceYears,
  bio: t.bio,
  rating: ratings ? t.rating : null,
});

export type AppTeam = { staffChoice: boolean; services: { serviceId: string; professionals: ReturnType<typeof person>[] }[] };

export async function appTeam(slug: string, branchId: string, serviceIds: string[]): Promise<AppResult<AppTeam>> {
  const found = await liveStudio(slug);
  if (!found.ok) return found;
  const { provider, live, seed, status } = found.data;
  if (!isBookable(status)) return notFound;
  if (!seed.branches.some((b) => b.id === branchId)) return notFound;
  const offered = servicesForBranch(seed, branchId);
  const listed = bookable(live);
  if (!serviceIds.every((id) => offered.some((s) => s.id === id) && listed.some((s) => s.id === id))) return notFound;
  if (!seed.org.showStaffSelection) return { ok: true, data: { staffChoice: false, services: [] } };
  const lists = await fetchEngineStaffByService(provider.engineProviderId!, branchId, serviceIds);
  if (serviceIds.some((id) => !lists[id])) return unavailable;
  return {
    ok: true,
    data: {
      staffChoice: true,
      services: serviceIds.map((id) => ({ serviceId: id, professionals: lists[id]!.map((t) => person(t, seed.org.enableStaffRatings)) })),
    },
  };
}
