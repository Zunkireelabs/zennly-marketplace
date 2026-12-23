import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, existsSync } from "node:fs";

/** ZAPP-15: the day strip's failed reads, a studio's limits and pins, and what Home shows. bookX and the database are faked. */
vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({
  provider: vi.fn(), providers: vi.fn(), live: vi.fn(), status: vi.fn(), lookup: vi.fn(), emails: vi.fn(), tiles: vi.fn(), collection: vi.fn(),
  online: vi.fn(), couples: vi.fn(), therapists: vi.fn(), staff: vi.fn(), rooms: vi.fn(), window: vi.fn(), busy: vi.fn(),
  closed: vi.fn(), hours: vi.fn(), headcount: vi.fn(),
}));
vi.mock("@/lib/providers-data", () => ({ getProvider: fake.provider, getProviders: fake.providers }));
vi.mock("@/lib/booking/load-provider", () => ({ loadLiveServices: fake.live, applyLive: () => {} }));
vi.mock("@/lib/booking/studio-status", async (original) => ({ ...(await original<object>()), getProviderBookingStatus: fake.status }));
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: () => true, engineBookingEnabled: () => true }));
vi.mock("@/lib/account/studio-lookup-fetch", () => ({ lookupOne: fake.lookup }));
vi.mock("@/lib/account/verified-emails", () => ({ verifiedEmails: fake.emails }));
vi.mock("@/lib/collections", () => ({ getCollectionTiles: fake.tiles, getCollection: fake.collection }));
vi.mock("@/lib/booking/engine-data", async (original) => ({
  ...(await original<object>()),
  readEngineOnlineBooking: fake.online,
  readEngineCoupleServiceIds: fake.couples,
  fetchEngineTherapists: fake.therapists,
  fetchEngineStaffByService: fake.staff,
  fetchEngineRooms: fake.rooms,
  fetchEngineAvailabilityWindow: fake.window,
  fetchEngineTherapistWindow: fake.busy,
  fetchEngineClosedRanges: fake.closed,
  fetchEngineBranchHours: fake.hours,
  fetchEngineGenderHeadcount: fake.headcount,
}));

import { getNepalToday, type SoloDay } from "@/lib/booking/engine-availability";
import { readDayTimes, readStripDays, takenTimes } from "@/lib/booking/free-times-server";
import { readRescheduleDays } from "@/lib/booking/reschedule-times-server";
import { BANNERS, homeContent, type HomeBanner } from "./home-content";
import { areas, branchesIn, serviceKinds, servicesOfKind, studiosIn } from "@/lib/areas";
import type { Provider } from "@/lib/providers";
import { realProviders } from "@/lib/providers-real";
import { studioBranches } from "@/lib/studio-branches";
import { appHome, appSearch, appStudio, branchPosition } from "./studios";

const BRANCH = "b0000000-0000-0000-0000-000000000001";
const SERVICE = "22222222-2222-2222-2222-222222222222";
const PRO = "33333333-3333-3333-3333-333333333333";
const addDays = (n: number) => new Date(Date.parse(getNepalToday()) + n * 864e5).toISOString().slice(0, 10);

const services = [
  { id: SERVICE, name: "Thai Massage", category: "Massage", durations: [60], price: 100, description: "" },
  { id: "combo", name: "Ritual", category: "Spa", durations: [90], price: 100, description: "" },
  { id: "couple", name: "For two", category: "Massage", durations: [60], price: 100, description: "" },
];
const provider = { slug: "nuad-thai-spa", name: "Nuad", city: "Kathmandu", region: "Nepal", location: "Lazimpat", address: "", modality: "Massage", modalities: ["Massage"], serviceCategories: ["Massage"], services, rating: 0, reviewCount: 0, isNew: true, image: "", engineProviderId: "org" };
const live = () => ({
  services,
  cancelCutoffHours: 12,
  branchDetails: [{ branch: { id: BRANCH, name: "Lazimpat" }, hours: null }],
  seed: {
    org: { showStaffSelection: true, enableRooms: false, enableStaffRatings: false },
    branches: [{ id: BRANCH, advanceBookingDays: 3, onlineBookingCapacity: null }],
    services: services.map((s) => ({ id: s.id, isCombo: s.id === "combo" })),
    links: [],
    excludedByBranch: {},
  },
});
// The fake seed has no branch links: every service is offered at the branch.
vi.mock("@/lib/booking/engine-shapes", async (original) => ({ ...(await original<object>()), servicesForBranch: (seed: { services: unknown[] }) => seed.services }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  fake.provider.mockResolvedValue(provider);
  fake.providers.mockResolvedValue([provider]);
  fake.live.mockImplementation(async () => live());
  fake.status.mockResolvedValue({ status: "live", phone: null });
  fake.tiles.mockResolvedValue([]);
  fake.online.mockResolvedValue({ maxServices: 1 });
  fake.couples.mockResolvedValue(["couple"]);
  fake.therapists.mockResolvedValue([{ id: PRO }]);
  fake.staff.mockResolvedValue({ [SERVICE]: [{ id: PRO, name: "Sita" }] });
  fake.rooms.mockResolvedValue([]);
  fake.window.mockResolvedValue({ rooms: [], bookings: [], noStaffStarts: new Set() });
  fake.busy.mockResolvedValue([]);
  // Day 1 is closed by hand.
  fake.closed.mockResolvedValue([{ startDate: addDays(1), endDate: addDays(1) }]);
  fake.hours.mockResolvedValue({ weekly: [], openTime: "10:00", closeTime: "12:00" });
  fake.headcount.mockResolvedValue({ male: 1, female: 1 });
});
afterEach(() => vi.unstubAllEnvs());

describe("the day strip for a new booking", () => {
  const ask = () => readStripDays({ slug: "nuad-thai-spa", branch: BRANCH, services: [SERVICE], staff: [] });

  it.each([1, 3])("max %i: today to the last bookable day, the closed one marked", async (maxServices) => {
    fake.online.mockResolvedValue({ maxServices });
    const result = await ask();
    if (!result.ok) throw new Error(result.code);
    expect(result.data.days.map((d) => d.date)).toEqual([0, 1, 2, 3].map(addDays));
    expect(result.data.days[1]).toMatchObject({ closed: true, closedReason: "closed-date", full: false });
    expect(result.data.days[2]).toMatchObject({ closed: false, full: false });
  });

  // readDayTimes is held to the website's page in free-times-server.test.ts, so the strip is held to it.
  it.each([1, 3])("max %i: a day is full exactly when its times are all taken", async (maxServices) => {
    fake.online.mockResolvedValue({ maxServices });
    const noStaffStarts = new Set(["10:00", "10:30", "11:00"].map((t) => `${addDays(2)}|${t}`));
    fake.window.mockResolvedValue({ rooms: [], bookings: [], noStaffStarts });
    const strip = await ask();
    if (!strip.ok) throw new Error(strip.code);
    expect(strip.data.days[2].full).toBe(true);
    for (const day of strip.data.days) {
      const one = await readDayTimes({ slug: "nuad-thai-spa", branch: BRANCH, date: day.date, services: [SERVICE], staff: [] });
      if (!one.ok) throw new Error(one.code);
      expect([day.date, day.closed, day.full]).toEqual([day.date, one.data.closed, !one.data.closed && one.data.times.length === 0]);
      if (day.date === addDays(2)) expect(one.data.taken).toEqual(["10:00", "10:30", "11:00"]);
    }
  });

  const failures: [string, number, () => void][] = [
    ["studio status", 1, () => fake.status.mockResolvedValue({ status: "error" })],
    ["studio settings", 1, () => fake.live.mockResolvedValue(null)],
    ["online booking", 1, () => fake.online.mockResolvedValue(null)],
    ["therapists", 1, () => fake.therapists.mockResolvedValue(null)],
    ["rooms and bookings", 1, () => fake.window.mockResolvedValue(null)],
    ["closed days", 1, () => fake.closed.mockResolvedValue(null)],
    ["hours", 1, () => fake.hours.mockResolvedValue(null)],
    ["therapist bookings", 1, () => fake.busy.mockResolvedValue(null)],
    ["staff lists", 3, () => fake.staff.mockResolvedValue({ [SERVICE]: null })],
    ["rooms and bookings", 3, () => fake.window.mockResolvedValue(null)],
    ["closed days", 3, () => fake.closed.mockResolvedValue(null)],
    ["hours", 3, () => fake.hours.mockResolvedValue(null)],
    ["therapist bookings", 3, () => fake.busy.mockResolvedValue(null)],
  ];
  it.each(failures)("%s fails (max %i): 503, never an empty strip", async (_name, maxServices, fail) => {
    fake.online.mockResolvedValue({ maxServices });
    fail();
    expect(await ask()).toEqual({ ok: false, status: 503, code: "UNAVAILABLE" });
  });

  it("headcount fails where the customer can't choose: 503", async () => {
    fake.live.mockImplementation(async () => {
      const answer = live();
      answer.seed.org.showStaffSelection = false;
      return answer;
    });
    fake.headcount.mockResolvedValue(null);
    expect(await ask()).toMatchObject({ status: 503 });
  });
});

describe("the day strip for moving a booking", () => {
  const ROW = { booking_number: "BK-1", visit_id: "v1", status: "confirmed", date: "2099-01-05", start_time: "10:00:00", end_time: "11:00:00", service_id: SERVICE, therapist_id: null, final_amount: 900, branch: { id: BRANCH } };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  let bookx: Record<string, () => Response>;
  const ask = () => readRescheduleDays({ id: "u1", email: "a@sample.test" }, { studio: "nuad-thai-spa", bookingNumber: "BK-1", staff: null });

  beforeEach(() => {
    vi.stubEnv("BOOK_SPA_FUNCTIONS_URL", "http://bookx.test");
    vi.stubEnv("BOOK_SPA_SELF_SERVICE_SECRET", "x");
    vi.stubEnv("BOOK_SPA_MARKETPLACE_SECRET", "y");
    bookx = { busy_times: () => json({ success: true, rows: [] }), branch_busy: () => json({ success: true, rows: [] }) };
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => bookx[JSON.parse(String(init.body)).action]()));
    fake.emails.mockResolvedValue(["a@sample.test"]);
    fake.lookup.mockResolvedValue({ found: true, reachable: true, bookings: [ROW] });
  });

  it("answers every day, without asking bookX's open_times", async () => {
    const result = await ask();
    if (!result.ok) throw new Error(result.code);
    expect(result.data.days.map((d) => [d.date, d.closed, d.full])).toContainEqual([addDays(1), true, false]);
    expect(result.data.days).toHaveLength(4);
  });

  const failures: [string, () => void][] = [
    ["booking lookup", () => fake.lookup.mockResolvedValue({ found: false, reachable: false, bookings: [] })],
    ["studio settings", () => fake.live.mockResolvedValue(null)],
    ["staff list", () => fake.staff.mockResolvedValue({ [SERVICE]: null })],
    ["rooms", () => fake.rooms.mockResolvedValue(null)],
    ["closed days", () => fake.closed.mockResolvedValue(null)],
    ["hours", () => fake.hours.mockResolvedValue(null)],
    ["busy_times", () => (bookx.busy_times = () => json({}, 500))],
    ["branch_busy", () => (bookx.branch_busy = () => json({}, 500))],
  ];
  it.each(failures)("%s fails: 503, never an empty strip", async (_name, fail) => {
    fail();
    expect(await ask()).toEqual({ ok: false, status: 503, code: "UNAVAILABLE" });
  });
});

it("taken is every start that isn't free and hasn't passed; none on a closed day", () => {
  const slot = (time24: string, isAvailable: boolean, isPast = false) => ({ time24, isAvailable, isPast });
  const day = { isClosed: false, slots: [slot("09:00", false, true), slot("10:00", false), slot("11:00", true)] } as unknown as SoloDay;
  expect(takenTimes(day)).toEqual(["10:00"]);
  expect(takenTimes({ ...day, isClosed: true })).toEqual([]);
});

describe("the studio answer", () => {
  it("says how many may be picked and which are booked alone", async () => {
    fake.online.mockResolvedValue({ maxServices: 3 });
    const result = await appStudio("nuad-thai-spa");
    if (!result.ok) throw new Error(result.code);
    expect(result.data.maxServices).toBe(3);
    expect(result.data.services.flatMap((g) => g.options.map((o) => [o.id, o.bookedAlone]))).toEqual([[SERVICE, false], ["combo", true], ["couple", true]]);
    expect(result.data.branches[0]).toMatchObject({ lat: 27.730428750138067, lng: 85.32523153069121 });
  });

  it.each([["online booking", fake.online], ["couple services", fake.couples]])("%s unread: 503", async (_name, read) => {
    read.mockResolvedValue(null);
    expect(await appStudio("nuad-thai-spa")).toMatchObject({ status: 503, code: "UNAVAILABLE" });
  });

  it("never guesses a branch's position", () => {
    expect(branchPosition("nuad-thai-spa", "no-such-branch", 4)).toEqual({ lat: null, lng: null });
    expect(branchPosition("nuad-thai-spa", "no-such-branch", 1)).toEqual({ lat: null, lng: null });
    expect(branchPosition("sami-s-brow-and-lashes", "any", 1).lat).toBeCloseTo(27.73, 2);
    expect(branchPosition("sami-s-brow-and-lashes", "any", 2)).toEqual({ lat: null, lng: null });
    expect(branchPosition("unknown", "any", 1)).toEqual({ lat: null, lng: null });
  });
});

describe("Home", () => {
  const banner = (over: Partial<HomeBanner>): HomeBanner => ({ ...BANNERS[0], ...over });
  const at = new Date("2027-01-10T18:30:00Z"); // 11 Jan, 00:15 in Nepal
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: at }));
  afterEach(() => void vi.useRealTimers());

  it("drops the winter poster after February", () => {
    const winter = (day: string) => homeContent(() => true, new Date(`${day}T06:00:00Z`)).banners.some((b) => b.title === "Winter Warm-up");
    expect([winter("2027-02-28"), winter("2027-03-01")]).toEqual([true, false]);
  });

  it("leaves out a banner outside its dates, by Nepal's day", () => {
    const list = [banner({ title: "ended", until: "2027-01-10" }), banner({ title: "last day", until: "2027-01-11" }), banner({ title: "starts", from: "2027-01-11" }), banner({ title: "later", from: "2027-01-12" })];
    expect(homeContent(() => true, at, list).banners.map((b) => b.title)).toEqual(["last day", "starts"]);
  });

  it("leaves out what a search finds nothing for", async () => {
    const home = await appHome();
    expect(home.tiles.map((t) => t.label)).toEqual(["Massage", "Spa & body"]);
    expect(home.banners.map((b) => b.title)).toEqual(["Restore & Retreat", "Slow Sunday", "Share Zennly. Get a free extra.", "Massage for letting go"]);
  });

  it("keeps everything when bookX didn't answer", async () => {
    fake.live.mockResolvedValue(null);
    const home = await appHome();
    expect(home.tiles).toHaveLength(6);
    expect(home.banners).toHaveLength(BANNERS.length);
  });

  it("uses pictures that exist, and the invite words of /refer", () => {
    const { tiles, banners } = homeContent(() => true);
    for (const { image } of [...tiles, ...banners]) expect(existsSync(`public${image}`), image).toBe(true);
    const refer = readFileSync("src/app/(marketplace)/refer/page.tsx", "utf8");
    const offer = BANNERS.find((b) => b.kind === "offer")!;
    expect(refer).toContain("Share Zennly. Get a free extra.");
    expect(refer).toContain(offer.line);
  });
});

// ---- ZAPP-17: what search results, filters and the area picker need ----

const real = (realProviders as Provider[]).filter((p) => p.engineProviderId);
const search = (over: Partial<Parameters<typeof appSearch>[0]> = {}) => appSearch({ where: "", what: "", openNow: false, branches: false, ...over });

describe("areas on home", () => {
  it("counts what the website's area pages count, for the real studios", async () => {
    fake.providers.mockResolvedValue(real);
    const home = await appHome();
    const expected = areas.map((a) => ({ name: a.name, city: a.city, studios: studiosIn(a, real).length, places: branchesIn(a, studiosIn(a, real)).length }));
    expect(home.areas).toEqual(expected.filter((a) => a.studios > 0));
    expect(home.areas.find((a) => a.name === "Lalitpur")).toMatchObject({ studios: 1, places: 2 });
  });

  it("leaves out an area with no studio", async () => {
    fake.providers.mockResolvedValue(real.filter((p) => p.slug === "sami-s-brow-and-lashes"));
    expect((await appHome()).areas.map((a) => a.name)).toEqual(["Kathmandu", "Lazimpat"]);
  });
});

describe("branches on search", () => {
  const listed = studioBranches["nuad-thai-spa"];
  const all = (open: string, close: string) => ({ weekly: [], openTime: open, closeTime: close });
  const four = () => ({
    ...live(),
    branchDetails: listed.map((b, i) => ({
      branch: { id: b.id!, name: b.name, address: `${b.name} road` },
      // open, open later than now, unknown hours, closed by hand today
      hours: [all("10:00", "19:30"), all("18:00", "20:00"), null, all("10:00", "19:00")][i],
    })),
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-01-11T06:00:00Z") }); // 11:45 in Nepal
    fake.live.mockImplementation(async () => four());
    fake.closed.mockImplementation(async (id: string) => (id === listed[3].id ? [{ startDate: "2027-01-11", endDate: "2027-01-11" }] : []));
  });
  afterEach(() => void vi.useRealTimers());

  it("gives each branch its pin, whether it is open, when it closes and what it offers", async () => {
    const { studios, incomplete } = await search({ branches: true });
    expect(incomplete).toBe(false);
    expect(studios[0].branches!.map((b) => [b.id, b.lat, b.lng, b.openNow, b.closesAt])).toEqual(
      listed.map((b, i) => [b.id, b.lat, b.lng, [true, false, null, false][i], i === 0 ? "19:30" : null]),
    );
    expect(studios[0].branches![0]).toMatchObject({ address: "Lazimpat road", serviceIds: [SERVICE, "combo", "couple"] });
    expect(fake.closed).toHaveBeenCalledTimes(4);
  });

  it("asks each branch once when only open studios are wanted", async () => {
    const { studios } = await search({ branches: true, openNow: true });
    expect(studios).toHaveLength(1);
    expect(fake.closed).toHaveBeenCalledTimes(4);
  });

  it("sends no branches, and reads none, unless asked", async () => {
    const { studios } = await search({ what: "massage" });
    expect(studios[0]).not.toHaveProperty("branches");
    expect(fake.closed).not.toHaveBeenCalled();
  });

  it("closed days unread: open unknown, no closing time", async () => {
    fake.closed.mockResolvedValue(null);
    const { studios } = await search({ branches: true });
    expect(studios[0].branches!.map((b) => [b.openNow, b.closesAt])).toEqual(Array(4).fill([null, null]));
  });

  it.each(["branchDetails", "seed"] as const)("%s unread: no branches, said to be incomplete", async (part) => {
    fake.live.mockImplementation(async () => ({ ...four(), [part]: null }));
    const result = await search({ branches: true });
    expect(result.incomplete).toBe(true);
    expect(result.studios[0].branches).toEqual([]);
  });

  it("bookX down: incomplete, no prices, nothing guessed", async () => {
    fake.live.mockResolvedValue(null);
    const result = await search({ branches: true });
    expect(result.incomplete).toBe(true);
    expect(result.studios[0]).toMatchObject({ fromPrice: null, live: false, services: [], branches: [] });
    // Which treatments it offers isn't known either.
    expect(await search({ treatment: "massage" })).toEqual({ studios: [], incomplete: true });
    expect((await appHome()).treatments.map((t) => t.slug)).toEqual(serviceKinds.map((k) => k.slug));
  });
});

describe("treatments", () => {
  // The services the two real studios list.
  const listed = real.flatMap((p) => p.services).filter((s) => !/voucher/i.test(`${s.name} ${s.category}`));
  beforeEach(() => void fake.live.mockImplementation(async () => ({ ...live(), services: listed })));

  it.each(serviceKinds.map((k) => [k.slug, k] as const))("%s: the same services as the website's area pages", async (slug, kind) => {
    const expected = servicesOfKind(kind, real).filter((s) => !/voucher/i.test(`${s.name} ${s.category}`)).map((s) => s.name).sort();
    const found = (await search({ treatment: slug })).studios.flatMap((s) => s.services);
    expect(found.map((s) => s.name).sort()).toEqual(expected);
    for (const s of found) expect(s.treatments).toContain(slug);
  });

  it("home offers only the treatments a live service has", async () => {
    fake.live.mockImplementation(async () => live());
    expect((await appHome()).treatments).toEqual([{ slug: "massage", label: "Massage" }]);
  });

  it("sends the name without its length, and keeps the name", async () => {
    fake.live.mockImplementation(async () => ({ ...live(), services: [{ ...services[0], name: "Foot Massage 60 min" }] }));
    expect((await search({ what: "foot" })).studios[0].services[0]).toMatchObject({ name: "Foot Massage 60 min", title: "Foot Massage" });
  });
});

describe("words and a treatment together", () => {
  const service = (name: string, category: string) => ({ ...services[0], id: name, name, category });
  const massages = [service("Thai Massage", "Massage"), service("Foot Massage", "Massage")];
  const scrub = service("Himalayan Salt Scrub", "Body Scrub");
  const facial = service("Glow Facial", "Facial");
  const offer = (...list: typeof massages) => fake.live.mockImplementation(async () => ({ ...live(), services: list }));
  const names = async (over: Parameters<typeof search>[0]) => (await search(over)).studios.map((s) => s.services.map((x) => x.name));
  beforeEach(() => void offer(...massages, scrub));

  it("the studio's name: all its services of that treatment", async () => {
    expect(await names({ what: "nuad", treatment: "massage" })).toEqual([["Thai Massage", "Foot Massage"]]);
  });

  it("a word only another treatment's service has: not returned, and no branch is read", async () => {
    expect(await search({ what: "himalayan", treatment: "massage", branches: true, openNow: true })).toEqual({ studios: [], incomplete: false });
    expect(fake.closed).not.toHaveBeenCalled();
  });

  it("the studio's kind: its facials, or not returned without any", async () => {
    expect(await names({ what: "massage", treatment: "facial" })).toEqual([]);
    offer(...massages, facial);
    expect(await names({ what: "massage", treatment: "facial" })).toEqual([["Glow Facial"]]);
  });

  it.each(["foot", "Nuad, foot!"])("%s: only the foot massages", async (what) => {
    expect(await names({ what, treatment: "massage" })).toEqual([["Foot Massage"]]);
  });

  it("no treatment: as before, with no services for a studio's name", async () => {
    expect(await names({ what: "nuad" })).toEqual([[]]);
    expect(await names({ what: "nuad foot" })).toEqual([[]]);
    expect(await names({ what: "himalayan" })).toEqual([["Himalayan Salt Scrub"]]);
    expect(await names({})).toEqual([[]]);
  });

  it("bookX unread: said to be incomplete", async () => {
    fake.live.mockResolvedValue(null);
    expect(await search({ what: "nuad", treatment: "massage" })).toEqual({ studios: [], incomplete: true });
  });
});
