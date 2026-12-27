import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Provider, Service } from "@/lib/providers";

/* ZAPP-37: the team answer's prices. Only bookX's client is faked, so the real reads run. */

const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
// The real client's answer is a builder that also takes an abort signal.
vi.mock("@/lib/booking/engine-client", () => ({
  getEngineClient: () => ({
    rpc: (...args: unknown[]) => {
      const answer: Promise<unknown> = rpc(...args);
      return Object.assign(answer, { abortSignal: () => answer });
    },
  }),
}));
vi.mock("@/lib/providers-data", () => ({
  getProvider: vi.fn(async () => ({ slug: "real", engineProviderId: "real-org", services: [] }) as unknown as Provider),
  getProviders: vi.fn(),
}));
vi.mock("@/lib/booking/load-provider", () => ({ loadLiveServices: vi.fn(), applyLive: vi.fn() }));
vi.mock("@/lib/booking/studio-status", async (original) => ({
  ...(await original<typeof import("@/lib/booking/studio-status")>()),
  getProviderBookingStatus: vi.fn(async () => ({ status: "live", phone: null })),
}));
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: () => true, engineBookingEnabled: () => true }));

import { fetchEnginePersonPrice } from "@/lib/booking/engine-data";
import { loadLiveServices } from "@/lib/booking/load-provider";
import { appTeam } from "./studios";

const service = (id: string, price: number): Service => ({ id, name: id, category: "Massage", durations: [60], price, description: "" });
const services = [service("tiered", 800), service("normal", 500), service("combo", 900), service("unpriced", 0)];

let staffChoice: boolean;
/** What bookX says: a person's price by id, or an error. */
let prices: Record<string, unknown>;
let tieredFails: boolean;
let enableStaffRatings: boolean;

beforeEach(() => {
  staffChoice = true;
  tieredFails = false;
  enableStaffRatings = false;
  // "junior" has no level: bookX's function answers the normal price.
  prices = { senior: 1600, junior: 800 };
  vi.mocked(loadLiveServices).mockImplementation(async () => ({
    services,
    serviceCategories: ["Massage"],
    fromPrice: 500,
    branchHours: null,
    branchDetails: [],
    seed: {
      org: { showStaffSelection: staffChoice, enableStaffRatings },
      branches: [{ id: "b" }],
      excludedByBranch: {},
      services: services.map((s) => ({ id: s.id, category: s.category, isCombo: s.id === "combo" })),
      links: [],
      branchInfo: null,
    } as never,
    cancelCutoffHours: null,
    rescheduleCutoffHours: null,
  }));
  rpc.mockReset().mockImplementation(async (fn: string, args: { p_therapist_id?: string }) => {
    if (fn === "public_get_bookable_services") {
      if (tieredFails) return { data: null, error: { message: "down" } };
      return { data: services.map((s) => ({ id: s.id, price_type: s.id === "normal" || s.id === "unpriced" ? "fixed" : "tiered" })), error: null };
    }
    if (fn === "public_get_bookable_therapists") return { data: [{ id: "senior", name: "S", position: "Lead", photo_url: "s.jpg", rating: 4.5 }, { id: "junior", name: "J" }], error: null };
    const value = prices[args.p_therapist_id!];
    return value instanceof Error ? { data: null, error: value } : { data: value, error: null };
  });
});

async function team(...ids: string[]) {
  const result = await appTeam("real", "b", ids);
  if (!result.ok) throw new Error(result.code);
  return result.data;
}
const pricesOf = async (id: string) => (await team(id)).services[0].professionals.map((p) => p.price);
const priceReads = () => rpc.mock.calls.filter(([fn]) => fn === "service_price_for_therapist").length;

describe("the team's prices (ZAPP-37)", () => {
  it("a tiered service: each person's own, and bookX's answer for one with no level", async () => {
    expect((await team("tiered", "normal")).pricedByPerson).toEqual(["tiered"]);
    expect(await pricesOf("tiered")).toEqual([1600, 800]);
    expect(rpc).toHaveBeenCalledWith("service_price_for_therapist", { p_service_id: "tiered", p_therapist_id: "senior" });
  });

  it("a normal service: the listed price, no read", async () => {
    expect(await pricesOf("normal")).toEqual([500, 500]);
    expect(priceReads()).toBe(0);
  });

  it("a tiered combo: not known, no read", async () => {
    expect((await team("combo")).pricedByPerson).toEqual(["combo"]);
    expect(await pricesOf("combo")).toEqual([null, null]);
    expect(priceReads()).toBe(0);
  });

  it("staff choice off: still says which vary", async () => {
    staffChoice = false;
    expect(await team("tiered", "normal")).toEqual({ staffChoice: false, pricedByPerson: ["tiered"], services: [] });
    expect(priceReads()).toBe(0);
  });

  it("tiered list unreadable: null, and the normal price is never shown as theirs", async () => {
    tieredFails = true;
    const data = await team("tiered", "normal");
    expect(data.pricedByPerson).toBeNull();
    expect(data.services.flatMap((s) => s.professionals.map((p) => p.price))).toEqual([null, null, null, null]);
  });

  it("one price unreadable: only that one is null", async () => {
    prices.senior = new Error("down");
    expect(await pricesOf("tiered")).toEqual([null, 800]);
  });

  it("a read that throws: not read, and the people are still there", async () => {
    const answer = rpc.getMockImplementation()!;
    rpc.mockImplementation((fn: string, args: object) => (fn === "public_get_bookable_therapists" ? answer(fn, args) : Promise.reject(new Error("boom"))));
    const data = await team("tiered");
    expect(data.pricedByPerson).toBeNull();
    expect(data.services[0].professionals.map((p) => p.price)).toEqual([null, null]);
  });

  it("one price read that throws: only that one is null", async () => {
    const answer = rpc.getMockImplementation()!;
    rpc.mockImplementation((fn: string, args: { p_therapist_id?: string }) =>
      args.p_therapist_id === "senior" ? Promise.reject(new Error("boom")) : answer(fn, args),
    );
    expect(await pricesOf("tiered")).toEqual([null, 800]);
  });

  it("a text number is read as one; 0 means no price, for a tiered person and a normal service", async () => {
    prices = { senior: "1600.00", junior: 0 };
    expect(await pricesOf("tiered")).toEqual([1600, null]);
    expect(await pricesOf("unpriced")).toEqual([null, null]);
  });

  it("every field the answer had before is unchanged", async () => {
    enableStaffRatings = true;
    expect(await team("tiered")).toMatchObject({
      staffChoice: true,
      services: [
        {
          serviceId: "tiered",
          professionals: [
            { id: "senior", name: "S", position: "Lead", photoUrl: "s.jpg", experienceYears: null, bio: null, rating: 4.5 },
            { id: "junior", name: "J", position: null, photoUrl: null, experienceYears: null, bio: null, rating: null },
          ],
        },
      ],
    });
  });

  it("a changed price shows on the next call, while the website keeps the one it read", async () => {
    const website = { id: "tiered", priceNpr: 800, isCombo: false, tiered: true };
    await expect(fetchEnginePersonPrice(website, "senior")).resolves.toBe(1600);
    expect(await pricesOf("tiered")).toEqual([1600, 800]);
    prices.senior = 2000;
    expect(await pricesOf("tiered")).toEqual([2000, 800]);
    await expect(fetchEnginePersonPrice(website, "senior")).resolves.toBe(1600);
  });
});

describe("a price read that doesn't answer (ZAPP-37)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /** Holds back one bookX read: it fails after 10 s, long after the route has given up on it. */
  function stall(which: (fn: string, person?: string) => boolean) {
    const answer = rpc.getMockImplementation()!;
    rpc.mockImplementation((fn: string, args: { p_therapist_id?: string }) =>
      which(fn, args.p_therapist_id) ? new Promise((_, reject) => setTimeout(reject, 10_000, new Error("late"))) : answer(fn, args),
    );
  }
  async function within5s(...ids: string[]) {
    let data: Awaited<ReturnType<typeof team>> | undefined;
    void team(...ids).then((d) => (data = d));
    await vi.advanceTimersByTimeAsync(5000);
    const got = data;
    await vi.advanceTimersByTimeAsync(10_000); // the late failure arrives: it must not go unhandled
    return got;
  }
  const namedPrices = (data: Awaited<ReturnType<typeof team>> | undefined) =>
    data?.services.flatMap((s) => s.professionals.map((p) => p.price));

  it("the tiered list: the people are there, pricedByPerson and their prices null", async () => {
    stall((fn) => fn === "public_get_bookable_services");
    const data = await within5s("tiered", "normal");
    expect(data?.pricedByPerson).toBeNull();
    expect(namedPrices(data)).toEqual([null, null, null, null]);
  });

  it("one person's price: only that one is null", async () => {
    stall((fn, person) => fn === "service_price_for_therapist" && person === "senior");
    expect(namedPrices(await within5s("tiered"))).toEqual([null, 800]);
  });
});
