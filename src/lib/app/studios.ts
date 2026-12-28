/**
 * ZAPP-11: what the app's home, search, studio and team screens read. Services, prices and hours come only from a
 * live bookX read: when bookX doesn't answer they are left out and said to be, never taken from the stored copy.
 */
import "server-only";
import { isDemoListing } from "@/lib/booking/demo-studios";
import { getNepalToday, isDateInRanges, minutesToTime24, nepalClock, slotRangeForDate, weeklyHoursRows, type BranchHours } from "@/lib/booking/engine-availability";
import { fetchEngineClosedRanges, fetchEngineStaffByService, fetchEngineTieredServiceIds, readEnginePersonPrice, type ClosedRange, type EngineTherapist } from "@/lib/booking/engine-data";
import { readEngineCoupleServiceIds, readEngineOnlineBooking } from "@/lib/booking/engine-data";
import { areas, branchesIn, serviceKinds, studiosIn } from "@/lib/areas";
import { isEngineActive } from "@/lib/booking/engine-flag";
import type { LiveServices } from "@/lib/booking/engine-live-services";
import { cheapestPrice, needsPersonPrice, rowPrice } from "@/lib/booking/engine-price";
import { servicesForBranch, type EngineSeed } from "@/lib/booking/engine-shapes";
import { applyLive, loadLiveServices } from "@/lib/booking/load-provider";
import { getProviderBookingStatus, isBookable } from "@/lib/booking/studio-status";
import { getCollection, getCollectionTiles } from "@/lib/collections";
import { destinationsOf } from "@/lib/home-rails";
import { isVoucher, type Provider, type Service } from "@/lib/providers";
import { getProvider, getProviders } from "@/lib/providers-data";
import { compareByRating, hasRating } from "@/lib/rating";
import { engineStudio, matches, placeText } from "@/lib/search";
import { isIn, understand } from "@/lib/search-engine";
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

/** What each listed branch says about itself, on the studio answer and on search. */
async function branchAnswer(
  slug: string,
  { branch, hours }: NonNullable<LiveServices["branchDetails"]>[number],
  branchCount: number,
  seed: EngineSeed,
  services: Service[],
) {
  return {
    id: branch.id,
    name: branch.name,
    address: branch.address,
    ...branchPosition(slug, branch.id, branchCount),
    openNow: await branchOpenNow(branch.id, hours),
    serviceIds: servicesForBranch(seed, branch.id).map((s) => s.id).filter((id) => services.some((s) => s.id === id)),
  };
}

/** Today's closing time in Nepal ("19:00"). Asked only of a branch that is open now. */
function closingTime(hours: BranchHours): string | null {
  const range = slotRangeForDate(getNepalToday(), hours);
  return typeof range === "object" ? minutesToTime24(range.endMin) : null;
}

/** The website's area pages' own rules for which service is which treatment. */
const isKind = (kind: (typeof serviceKinds)[number], s: Pick<Service, "name" | "category">) => kind.match.test(`${s.name} ${s.category}`);
const kindsOf = (s: Pick<Service, "name" | "category">) => serviceKinds.filter((k) => isKind(k, s)).map((k) => k.slug);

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
  const searched = studios.map(({ provider, live }) => engineStudio(provider, live, live ? bookable(live) : []));
  const unanswered = studios.some((s) => !s.live);
  const exists = (to: HomeTarget) => {
    if (to.type === "search") return unanswered || understand(to.what, searched).matches.length > 0;
    if (to.type === "studio") return real.has(to.slug);
    if (to.type === "collection") return shown.some((c) => c.slug === to.slug);
    return true;
  };
  const providers = studios.map((s) => s.provider);
  // shortcut: places counts the outlets in studio-branches.ts, as the area pages do; a studio with none listed adds 0.
  const inAreas = areas.map((area) => {
    const here = studiosIn(area, providers);
    return { name: area.name, city: area.city, studios: here.length, places: branchesIn(area, here).length };
  });
  // A studio bookX didn't answer for might offer anything, so then no treatment is left out.
  const offered = studios.some((s) => !s.live)
    ? serviceKinds
    : serviceKinds.filter((k) => studios.some(({ live }) => bookable(live!).some((s) => isKind(k, s))));
  return {
    studios: studios.map(card),
    areas: inAreas.filter((a) => a.studios > 0),
    treatments: offered.map(({ slug, label }) => ({ slug, label })),
    collections: shown,
    ...homeContent(exists),
    destinations: destinationsOf(providers),
    minAppVersion: MIN_APP_VERSION,
  };
}

type SearchInput = { where: string; what: string; openNow: boolean; treatment?: string; branches?: boolean; allServices?: boolean };

export async function appSearch({ where, what, openNow: onlyOpen, treatment, branches: withBranches, allServices }: SearchInput) {
  let incomplete = false;
  const kind = serviceKinds.find((k) => k.slug === treatment);
  const studios = (await appStudios()).map(({ provider, live }) => {
    const all = live ? bookable(live) : [];
    // A picked treatment narrows what the engine reads, so `elsewhere` is right with it too.
    return { ...engineStudio(provider, live, kind ? all.filter((s) => isKind(kind, s)) : all), all };
  });
  type Searched = (typeof studios)[number];
  // Over all the studios, so which words are known doesn't depend on Where.
  const found = what.trim() ? understand<Service, Searched>(what, kind ? studios.filter((s) => s.services.length > 0) : studios) : null;
  const area = found?.area ?? null;
  // A place typed among the words wins over Where.
  const inWhere = (s: Searched) => area !== null || matches(placeText(s.provider), where);
  if (studios.some((s) => !s.live && inWhere(s))) incomplete = true;

  /** The studio's services at the branches in that place; all of them when that isn't known or no place is typed. */
  function offeredIn(studio: Searched, only: string | null) {
    const there = only === null ? [] : studio.branches.filter((b) => isIn(b.place, only));
    if (!there.length || there.some((b) => !b.services)) return studio.services;
    const offered = new Set(there.flatMap((b) => b.services ?? []));
    return studio.services.filter((s) => offered.has(s));
  }

  async function answer(studio: Searched, services: Service[], only: string | null) {
    const { provider: p, live } = studio;
    const there = only === null ? null : new Set(studio.branches.filter((b) => isIn(b.place, only)).map((b) => b.id));
    const listed = (live?.branchDetails ?? []).filter((d) => !there || there.has(d.branch.id));
    let branches: (Awaited<ReturnType<typeof branchAnswer>> & { closesAt: string | null })[] | undefined;
    if (withBranches) {
      const { seed, branchDetails: details } = live ?? {};
      // Without both, which branches there are or what each offers isn't known.
      if (!seed || !details) incomplete = true;
      branches = await Promise.all(
        (seed ? listed : []).map(async (d) => {
          const branch = await branchAnswer(p.slug, d, details!.length, seed!, studio.all);
          return { ...branch, closesAt: branch.openNow && d.hours ? closingTime(d.hours) : null };
        }),
      );
    }
    if (onlyOpen) {
      // Branches already asked about aren't asked twice.
      const open = branches?.length
        ? branches.map((b) => b.openNow)
        : await Promise.all(listed.map((d) => branchOpenNow(d.branch.id, d.hours)));
      if (!open.includes(true)) {
        if (!live?.branchDetails || open.includes(null)) incomplete = true;
        return null;
      }
    }
    return {
      ...card(studio),
      services: services.map((s) => ({ ...option(s), category: s.category, title: withoutLength(s.name), treatments: kindsOf(s) })),
      ...(branches && { branches }),
    };
  }

  // Found by name or kind of studio only = no service singled out, so all of them.
  const worded = (m: { studio: Searched; services: Service[] }, only: string | null) => ({
    studio: m.studio,
    services: m.services.length ? m.services : offeredIn(m.studio, only),
  });
  // With no words typed and no treatment picked, no service "matched", unless every service was asked for (ZAPP-61).
  const matched = found
    ? found.matches.map((m) => worded(m, area)).filter((m) => inWhere(m.studio))
    : studios
        .filter((s) => inWhere(s) && (!kind || s.services.length > 0))
        .map((s) => ({ studio: s, services: kind || allServices ? s.services : [] }));
  // Named, but with none of the picked treatment there: not listed there, shown as elsewhere.
  const there = kind ? matched.filter((m) => m.services.length > 0) : matched;
  const away = there.length
    ? (found?.elsewhere ?? []).map((m) => worded(m, null))
    : [...matched.map((m) => ({ studio: m.studio, services: m.studio.services })), ...(found?.elsewhere ?? []).map((m) => worded(m, null))];
  const list = async (items: typeof matched, only: string | null) =>
    (await Promise.all(items.map((m) => answer(m.studio, m.services, only)))).filter((s) => s !== null);
  const [here, elsewhere] = await Promise.all([list(there, area), list(away, null)]);

  return {
    studios: here,
    elsewhere,
    understood: found && { what: found.label, area, changed: found.changed },
    incomplete,
  };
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
    details.map(async (d) => ({
      ...(await branchAnswer(p.slug, d, details.length, seed, services)),
      phone: d.branch.phone,
      mapsUrl: d.branch.mapsUrl,
      hours: d.hours ? weeklyHoursRows(d.hours) : null,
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

/** ZAPP-42: the whole team answer's time. The app gives up after 8 s, so this leaves 2 for the phone's network. */
const TEAM_MS = 6000;
/** ZAPP-37: one price or tiered-list read's own limit, so a slow one can't hold the others. */
const PRICE_READ_MS = 2500;
/** ZAPP-42: price reads at once, over all the picked services. 200 reads of 150 ms take under 4 s at 8, over 7 at 4. */
const PRICE_READS = 8;

/** Too slow or thrown = not read (null). The read itself is not cancelled here: the website may share it. */
async function within<T>(read: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, ms, null);
  });
  const answered = read.catch((error) => {
    console.error("[app-api] team read failed", error);
    return null;
  });
  try {
    return await Promise.race([answered, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A price read that is given up on is aborted, so no more than PRICE_READS are ever open to bookX. */
async function personPrice(serviceId: string, therapistId: string, ms: number) {
  const abort = new AbortController();
  const value = await within(readEnginePersonPrice(serviceId, therapistId, abort.signal), ms);
  abort.abort();
  return value;
}

export type AppTeam = {
  staffChoice: boolean;
  /** ZAPP-37: the picked services whose price depends on who does them; null = couldn't be read. */
  pricedByPerson: string[] | null;
  /** price: what that person charges for that service; null = not known. */
  services: { serviceId: string; professionals: (ReturnType<typeof person> & { price: number | null })[] }[];
};

export async function appTeam(slug: string, branchId: string, serviceIds: string[]): Promise<AppResult<AppTeam>> {
  const end = Date.now() + TEAM_MS;
  const left = () => Math.max(0, end - Date.now());
  const found = await within(liveStudio(slug), left());
  if (!found) return unavailable;
  if (!found.ok) return found;
  const { provider, live, seed, status } = found.data;
  if (!isBookable(status)) return notFound;
  if (!seed.branches.some((b) => b.id === branchId)) return notFound;
  const offered = servicesForBranch(seed, branchId);
  const listed = bookable(live);
  if (!serviceIds.every((id) => offered.some((s) => s.id === id) && listed.some((s) => s.id === id))) return notFound;
  const staffChoice = seed.org.showStaffSelection;
  const [tiered, lists] = await Promise.all([
    within(fetchEngineTieredServiceIds(provider.engineProviderId!), Math.min(PRICE_READ_MS, left())),
    staffChoice ? within(fetchEngineStaffByService(provider.engineProviderId!, branchId, serviceIds), left()) : null,
  ]);
  const pricedByPerson = tiered && serviceIds.filter((id) => tiered.has(id));
  if (!staffChoice) return { ok: true, data: { staffChoice: false, pricedByPerson, services: [] } };
  if (!lists || serviceIds.some((id) => !lists[id])) return unavailable;
  // shortcut: one price read per person on each tiered service; batch it in bookX if a studio's team outgrows PRICE_READS.
  const reads: (() => Promise<void>)[] = [];
  const services = serviceIds.map((id) => {
    const priced = {
      id,
      priceNpr: listed.find((s) => s.id === id)!.price,
      isCombo: seed.services.some((s) => s.id === id && s.isCombo),
      tiered: tiered ? tiered.has(id) : null,
    };
    const professionals = lists[id]!.map((t) => {
      const row = { ...person(t, seed.org.enableStaffRatings), price: null as number | null };
      const fill = (own: number | null) => {
        const theirs = rowPrice(priced, t.id, own);
        row.price = theirs === null ? null : price(theirs);
      };
      if (needsPersonPrice(priced)) reads.push(async () => fill(await personPrice(id, t.id, Math.min(PRICE_READ_MS, left()))));
      else fill(null);
      return row;
    });
    return { serviceId: id, professionals };
  });
  // Once time is up no new read starts, and the prices still waiting stay null.
  let next = 0;
  await Promise.all(
    Array.from({ length: PRICE_READS }, async () => {
      while (next < reads.length && left() > 0) await reads[next++]();
    }),
  );
  return { ok: true, data: { staffChoice: true, pricedByPerson, services } };
}
