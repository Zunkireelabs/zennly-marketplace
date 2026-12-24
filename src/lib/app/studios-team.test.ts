import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Provider, Service } from "@/lib/providers";

/* ZAPP-37: the team answer's prices. Only bookX's client is faked, so the real reads run. */

const rpc = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/booking/engine-client", () => ({ getEngineClient: () => ({ rpc }) }));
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
const services = [service("tiered", 800), service("normal", 500), service("combo", 900)];

let staffChoice: boolean;
/** What bookX says: a person's price by id, or an error. */
let prices: Record<string, unknown>;
let tieredFails: boolean;

beforeEach(() => {
  staffChoice = true;
  tieredFails = false;
  // "junior" has no level: bookX's function answers the normal price.
  prices = { senior: 1600, junior: 800 };
  vi.mocked(loadLiveServices).mockImplementation(async () => ({
    services,
    serviceCategories: ["Massage"],
    fromPrice: 500,
    branchHours: null,
    branchDetails: [],
    seed: {
      org: { showStaffSelection: staffChoice, enableStaffRatings: false },
      branches: [{ id: "b" }],
      excludedByBranch: {},
      services: services.map((s) => ({ id: s.id, category: s.category, isCombo: s.id === "combo" })),
      links: [],
      branchInfo: null,
    } as never,
    cancelCutoffHours: null,
  }));
  rpc.mockReset().mockImplementation(async (fn: string, args: { p_therapist_id?: string }) => {
    if (fn === "public_get_bookable_services") {
      if (tieredFails) return { data: null, error: { message: "down" } };
      return { data: services.map((s) => ({ id: s.id, price_type: s.id === "normal" ? "fixed" : "tiered" })), error: null };
    }
    if (fn === "public_get_bookable_therapists") return { data: [{ id: "senior", name: "S" }, { id: "junior", name: "J" }], error: null };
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

  it("a price of 0 or a text number is taken as the website takes it", async () => {
    prices = { senior: "1600.00", junior: 0 };
    expect(await pricesOf("tiered")).toEqual([1600, 0]);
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
