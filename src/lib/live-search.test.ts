import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const getProviders = vi.fn();
vi.mock("./providers-data", () => ({ getProviders: () => getProviders() }));

import { fetchLiveServices, resetLiveServicesCache } from "./booking/engine-live-services";
import { RPC_ROWS, SCENARIOS, scenarioFetch } from "./booking/engine-live-services.fixtures";
import { getHomeRails } from "./home-rails";
import { searchStudios } from "./search";

const row = (id: string, name: string, category_name: string, price: number) => ({ id, name, category_name, duration_minutes: 60, price_npr: price, effective_price_npr: price });
const LIVE = {
  ...SCENARIOS["scope on: full studio"].replies,
  "rpc/public_get_bookable_services": [
    ...RPC_ROWS,
    row("v1", "Worth 1,000", "Gift Vouchers", 9000),
    row("z1", "Unpriced Ritual", "Rituals", 0),
  ],
};
const stored = (over: Record<string, unknown> = {}) => ({
  slug: "spa", name: "Spa", city: "Kathmandu", region: "Nepal", location: "Thamel", address: "Thamel", modality: "Spa", modalities: ["Spa"],
  intro: [], rating: 4, reviewCount: 1, tone: "", image: "", isNew: false, isRecommended: false, engineProviderId: "spa", fromPrice: 900,
  serviceCategories: ["Massage"],
  services: [
    { id: "o1", name: "Thai Massage - 60min", category: "Massage", durations: [60], price: 1700, description: "" },
    { id: "o2", name: "Retired Scrub", category: "Massage", durations: [60], price: 900, description: "" },
  ],
  ...over,
});
const suggested = async () => Object.fromEntries((await getHomeRails()).searchIndex.treatments.map((t) => [t.name, t.fromPrice]));
const found = async (what: string) => (await searchStudios({ where: "", what })).results.map((r) => r.fromPrice);
const STORED = { "Thai Massage - 60min": 1700, "Retired Scrub": 900 };

beforeEach(() => {
  resetLiveServicesCache();
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.example.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
  vi.stubEnv("NEXT_PUBLIC_ENGINE_BOOKING", "on");
  getProviders.mockReset().mockImplementation(async () => [stored()]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const warm = async () => {
  vi.stubGlobal("fetch", vi.fn(scenarioFetch(LIVE)));
  expect(await fetchLiveServices("spa", { scopeToBranches: true })).not.toBeNull();
};
const never = () => vi.fn(() => new Promise<Response>(() => {}));

describe("search uses the live services in memory (ZMKT-175)", () => {
  it("suggests live names and prices; a service bookX no longer lists is gone", async () => {
    await warm();
    expect(await suggested()).toEqual({ "Thai Massage - 60min": 2500, "Deep Tissue - 90min": 3600 });
  });

  it("/search matches live names and shows the live from price; a removed service finds nothing", async () => {
    await warm();
    expect(await found("deep tissue")).toEqual([2500]);
    expect(await found("retired scrub")).toEqual([]);
  });

  it("vouchers and services without a price are not matched, by name or by category", async () => {
    await warm();
    for (const what of ["worth", "voucher", "unpriced", "rituals", "consult"]) expect(await found(what)).toEqual([]);
  });

  it("the stored copy follows the same rule, and a studio with no bookX link is left alone", async () => {
    vi.stubGlobal("fetch", never());
    getProviders.mockImplementation(async () => [
      stored({
        engineProviderId: undefined,
        serviceCategories: ["Massage", "Yoga"],
        services: [...stored().services, { id: "o3", name: "Gift Voucher", category: "Massage", durations: [60], price: 500, description: "" }],
      }),
    ]);
    expect(await suggested()).toEqual(STORED);
    // ZMKT-198: a category with no service in it is not something the engine can offer.
    expect(await found("yoga")).toEqual([]);
    expect(await found("voucher")).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("bookX says there are no services: nothing suggested or matched, the studio itself still found (ZMKT-185)", async () => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ ...LIVE, "rpc/public_get_bookable_services": [] })));
    await fetchLiveServices("spa", { scopeToBranches: true });
    expect(await suggested()).toEqual({});
    expect(await found("thai massage")).toEqual([]);
    expect(await found("spa")).toEqual([0]);
  });

  // Fake timers never advance here, so an answer proves nobody waited. Starting a read would un-cache the page.
  it("bookX never answers, nothing in memory: the stored copy, at once", async () => {
    vi.stubGlobal("fetch", never());
    expect(await suggested()).toEqual(STORED);
    expect(await found("retired scrub")).toEqual([900]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("bookX never answers, the copy is a day old: still the live copy, at once", async () => {
    await warm();
    vi.stubGlobal("fetch", never());
    vi.setSystemTime(Date.now() + 24 * 60 * 60_000);
    expect((await suggested())["Deep Tissue - 90min"]).toBe(3600);
    expect(await found("deep tissue")).toEqual([2500]);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("search in another script (ZMKT-195)", () => {
  const names = async (what: string, where = "") => (await searchStudios({ where, what })).results.map((r) => r.name);

  beforeEach(() => {
    vi.stubGlobal("fetch", never());
    getProviders.mockImplementation(async () => [
      stored({ engineProviderId: undefined }),
      stored({ slug: "np", name: "किताब घर", engineProviderId: undefined }),
      stored({ slug: "cafe", name: "Café Lotus", engineProviderId: undefined }),
    ]);
  });

  it("a Nepali word finds only the studios whose text has it, never all of them", async () => {
    expect(await names("किताब")).toEqual(["किताब घर"]);
    expect(await names("योग")).toEqual([]);
    expect(await names("", "पोखरा")).toEqual([]);
    // Vowel signs are part of the word: घरो is not घर.
    expect(await names("घरो")).toEqual([]);
  });

  it("Latin accents still don't matter, and emoji are still ignored", async () => {
    for (const what of ["café", "cafe", "CAFÉ lotus"]) expect(await names(what)).toEqual(["Café Lotus"]);
    expect(await names("lotus ❤️")).toEqual(["Café Lotus"]);
  });
});
