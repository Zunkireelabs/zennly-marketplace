import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Provider, Service } from "@/lib/providers";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/providers-data", async () => {
  const { visibleProviders } = await import("@/lib/booking/demo-studios");
  return {
    getProviders: vi.fn(async () => visibleProviders([real(), demo()])),
    getProvider: vi.fn(async (slug: string) => [real(), demo()].find((p) => p.slug === slug)),
  };
});
vi.mock("@/lib/booking/load-provider", async (original) => ({
  ...(await original<typeof import("@/lib/booking/load-provider")>()),
  loadLiveServices: vi.fn(),
}));
vi.mock("@/lib/booking/studio-status", async (original) => ({
  ...(await original<typeof import("@/lib/booking/studio-status")>()),
  getProviderBookingStatus: vi.fn(async () => ({ status: "live", phone: null })),
}));
vi.mock("@/lib/collections", () => ({ getCollectionTiles: vi.fn(async () => []), getCollection: vi.fn() }));
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: (id?: string) => Boolean(id), engineBookingEnabled: () => true }));

import { NextRequest } from "next/server";
import { GET as searchRoute } from "@/app/(marketplace)/api/app/v1/search/route";
import { loadLiveServices } from "@/lib/booking/load-provider";
import { isVoucher } from "@/lib/providers";
import { appHome, appSearch, appStudio, appTeam, groupByLength, openNow } from "./studios";

const service = (name: string, price = 100, category = "Massage", minutes = 60): Service => ({
  id: name,
  name,
  category,
  durations: [minutes],
  price,
  description: "",
});

/** The stored copy: one price (999) that must never reach the app. */
function provider(slug: string, engineProviderId?: string): Provider {
  return {
    slug,
    name: slug,
    city: "Kathmandu",
    region: "Nepal",
    location: "Lazimpat",
    address: "Stored road",
    modality: "Massage",
    modalities: ["Massage"],
    serviceCategories: ["Stored"],
    services: [service("Stored massage", 999)],
    fromPrice: 999,
    rating: 0,
    reviewCount: 0,
    isNew: true,
    image: "",
    engineProviderId,
  } as unknown as Provider;
}
const real = () => provider("real", "real-org");
const demo = () => provider("demo");

const liveAnswer = () => ({
  services: [service("Gift Voucher - 60 min", 10), service("Salt Scrub", 500), service("Free thing", 0)],
  serviceCategories: ["Massage"],
  fromPrice: 10,
  branchHours: null,
  branchDetails: null,
  seed: null,
  cancelCutoffHours: null,
  rescheduleCutoffHours: null,
});

beforeEach(() => vi.mocked(loadLiveServices).mockImplementation(async () => liveAnswer()));
afterEach(() => vi.unstubAllEnvs());

describe.each(["on", ""])("demo switch %j", (value) => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_SHOW_DEMO_STUDIOS", value));

  it("never shows a demo studio", async () => {
    expect((await appHome()).studios.map((s) => s.slug)).toEqual(["real"]);
    expect((await appSearch({ where: "", what: "", openNow: false })).studios.map((s) => s.slug)).toEqual(["real"]);
    expect(await appStudio("demo")).toMatchObject({ status: 404 });
    expect(await appTeam("demo", "b", ["s"])).toMatchObject({ status: 404 });
  });
});

it("keeps vouchers out of the from price and the search", async () => {
  expect((await appHome()).studios[0]).toMatchObject({ fromPrice: 500, live: true });
  expect((await appSearch({ where: "", what: "voucher", openNow: false })).studios).toEqual([]);
  expect((await appSearch({ where: "", what: "salt scrub", openNow: false })).studios[0].services).toMatchObject([{ name: "Salt Scrub" }]);
});

describe("bookX doesn't answer", () => {
  beforeEach(() => vi.mocked(loadLiveServices).mockImplementation(async () => null));

  it("says so and never uses the stored copy", async () => {
    const home = await appHome();
    expect(home.studios[0]).toMatchObject({ fromPrice: null, live: false });
    expect(JSON.stringify(home)).not.toContain("999");
    expect(await appSearch({ where: "", what: "stored", openNow: false })).toMatchObject({ studios: [], elsewhere: [], incomplete: true });
    const byName = await appSearch({ where: "lazimpat", what: "real", openNow: false });
    expect(byName).toMatchObject({ incomplete: true, studios: [{ slug: "real", fromPrice: null, services: [] }] });
    expect(await appStudio("real")).toMatchObject({ status: 503, code: "UNAVAILABLE" });
    expect(await appTeam("real", "b", ["s"])).toMatchObject({ status: 503 });
  });
});

it("knows a voucher by its name or category", () => {
  expect(isVoucher(service("Worth VOUCHER - 1,000"))).toBe(true);
  expect(isVoucher(service("Anything", 1, "Gift Vouchers"))).toBe(true);
  expect(isVoucher(service("Thai Massage"))).toBe(false);
});

it("groups only names that differ by their length", () => {
  const groups = groupByLength([
    service("Thai Massage 90 min", 3, "Massage", 90),
    service("Thai Massage - 60 mins", 2),
    service("Thai Massage (1 hour) Deluxe"),
    service("Thai Massage 60 min", 2, "Spa"),
    service("Free", 0),
  ]);
  expect(groups.map((g) => [g.name, g.category, g.options.map((o) => o.minutes)])).toEqual([
    ["Thai Massage", "Massage", [60, 90]],
    ["Thai Massage Deluxe", "Massage", [60]],
    ["Thai Massage", "Spa", [60]],
    ["Free", "Massage", [60]],
  ]);
  expect(groups[3].options[0].price).toBeNull();
});

it("answers open now in Nepal time, and null when unknown", () => {
  const hours = { weekly: [], openTime: "10:00", closeTime: "18:00" };
  const at = (utc: string) => new Date(`2026-12-22T${utc}:00Z`); // Nepal is +05:45
  expect(openNow(hours, [], at("04:15"))).toBe(true); // 10:00
  expect(openNow(hours, [], at("04:14"))).toBe(false);
  expect(openNow(hours, [], at("12:15"))).toBe(false); // 18:00
  expect(openNow(hours, [{ startDate: "2026-12-22", endDate: "2026-12-22" }], at("06:00"))).toBe(false);
  expect(openNow(null, [], at("06:00"))).toBeNull();
  expect(openNow(hours, null, at("06:00"))).toBeNull();
  expect(openNow({ weekly: [], openTime: null, closeTime: null }, [], at("06:00"))).toBeNull();
});

it("a studio with nothing to book is an answer, not a failure: no price, no services, not 'incomplete' (ZMKT-185)", async () => {
  vi.mocked(loadLiveServices).mockImplementation(async () => ({ ...liveAnswer(), services: [], serviceCategories: [], fromPrice: 0 }));
  const home = await appHome();
  expect(home.studios[0]).toMatchObject({ fromPrice: null, live: true });
  expect(home.treatments).toEqual([]);
  expect(await appSearch({ where: "", what: "salt scrub", openNow: false })).toMatchObject({ studios: [], elsewhere: [], incomplete: false });
  expect((await appSearch({ where: "", what: "real", openNow: false })).studios).toMatchObject([{ slug: "real", fromPrice: null, services: [] }]);
});

describe("services=all (ZAPP-61)", () => {
  const blank = { where: "", what: "", openNow: false };
  const names = async (input: Partial<Parameters<typeof appSearch>[0]>) =>
    (await appSearch({ ...blank, ...input })).studios.map((s) => s.services.map((x) => x.name));
  const get = (query: string) => searchRoute(new NextRequest(`http://localhost/api/app/v1/search${query}`));

  it("sends no services without it", async () => {
    expect(await names({})).toEqual([[]]);
    expect(await names({ what: "  " })).toEqual([[]]);
  });

  it("sends every bookable service, in the usual shape, and no voucher", async () => {
    for (const what of ["", "  "]) expect(await names({ what, allServices: true })).toEqual([["Salt Scrub", "Free thing"]]);
    const [studio] = (await appSearch({ ...blank, allServices: true })).studios;
    const [worded] = (await appSearch({ ...blank, what: "salt scrub" })).studios;
    expect(studio.services[0]).toStrictEqual(worded.services[0]);
  });

  it("still lists a studio with nothing to book", async () => {
    vi.mocked(loadLiveServices).mockImplementation(async () => ({ ...liveAnswer(), services: [] }));
    expect(await appSearch({ ...blank, allServices: true })).toMatchObject({ incomplete: false, studios: [{ slug: "real", services: [] }] });
  });

  it("changes nothing when there are words or a treatment", async () => {
    for (const input of [{ what: "salt" }, { what: "real" }, { what: "nothing" }, { treatment: "massage" }, { treatment: "massage", what: "real" }]) {
      expect(await appSearch({ ...blank, ...input, allServices: true })).toStrictEqual(await appSearch({ ...blank, ...input }));
    }
  });

  it("says incomplete and uses no stored copy when bookX doesn't answer", async () => {
    vi.mocked(loadLiveServices).mockImplementation(async () => null);
    const answer = await appSearch({ ...blank, allServices: true });
    expect(answer).toMatchObject({ incomplete: true, studios: [{ slug: "real", services: [] }] });
    expect(JSON.stringify(answer)).not.toContain("999");
  });

  it("is read by the route: only 'all', off by default", async () => {
    vi.stubEnv("APP_API_ENABLED", "on");
    const sent = async (query: string) => (await (await get(query)).json()).data.studios[0].services.length;
    expect(await sent("")).toBe(0);
    expect(await sent("?services=all")).toBe(2);
    for (const query of ["?services=", "?services=true", "?services=ALL", "?services=none"]) {
      const refused = await get(query);
      expect([refused.status, await refused.json()]).toEqual([400, { ok: false, code: "INVALID_REQUEST" }]);
    }
  });
});

describe("search in another script (ZMKT-195)", () => {
  const found = async (what: string, treatment?: string) => (await appSearch({ where: "", what, openNow: false, treatment })).studios.map((s) => s.slug);

  it("a Nepali word nobody's text has finds nothing, with or without a treatment picked", async () => {
    vi.mocked(loadLiveServices).mockImplementation(async () => ({ ...liveAnswer(), services: [service("Thai Massage", 500)] }));
    expect(await found("", "massage")).toEqual(["real"]);
    expect(await found("किताब")).toEqual([]);
    expect(await found("किताब", "massage")).toEqual([]);
    vi.stubEnv("APP_API_ENABLED", "on");
    const route = await searchRoute(new NextRequest(`http://t/api/app/v1/search?what=${encodeURIComponent("किताब")}&treatment=massage`));
    expect(await route.json()).toMatchObject({ ok: true, data: { studios: [] } });
  });

  it("a Nepali service name is found, with a treatment picked too", async () => {
    vi.mocked(loadLiveServices).mockImplementation(async () => ({ ...liveAnswer(), services: [service("Thai Massage किताब", 500), service("Head Massage", 400)] }));
    for (const treatment of [undefined, "massage"]) {
      const [studio] = (await appSearch({ where: "", what: "किताब", openNow: false, treatment })).studios;
      expect(studio.services.map((s) => s.name)).toEqual(["Thai Massage किताब"]);
    }
  });
});
