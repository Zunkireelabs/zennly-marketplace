import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchLiveServices, resetLiveServicesCache } from "./engine-live-services";
import { SCENARIOS, scenarioFetch } from "./engine-live-services.fixtures";

/**
 * ZMKT-41 parity: the parallel reads must give exactly what the old one-after-another reads gave.
 * The snapshot file next to this test was recorded from the OLD fetchLiveServices (before ZMKT-41)
 * over these fixtures, then left untouched: any difference in output fails here. Changed on purpose since: an
 * empty rpc answer, and a list no branch offers, now give no services (ZMKT-185).
 */
beforeEach(() => {
  resetLiveServicesCache();
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.example.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("fetchLiveServices output is unchanged by ZMKT-41", () => {
  it.each(Object.entries(SCENARIOS))("%s", async (_name, { scope, replies }) => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(replies)));
    const live = await fetchLiveServices("fixture-spa", { scopeToBranches: scope });
    // ZMKT-55 added a `seed` field; the four original fields must stay exactly as recorded.
    expect(live && { services: live.services, serviceCategories: live.serviceCategories, fromPrice: live.fromPrice, branchHours: live.branchHours }).toMatchSnapshot();
  });
});

describe("the booking pages' seed, from the same reads (ZMKT-55)", () => {
  it.each(Object.entries(SCENARIOS))("%s", async (_name, { scope, replies }) => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(replies)));
    const live = await fetchLiveServices("fixture-spa", { scopeToBranches: scope });
    expect(live?.seed ?? null).toMatchSnapshot();
  });
});

describe("the seed's branch info (ZMKT-59)", () => {
  it("hours are shaped like the browser's own read: the four columns, no branch_id; open/close from the branch", async () => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(SCENARIOS["scope on: full studio"]!.replies)));
    const info = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!.seed!.branchInfo!;
    const main = info["b0000000-0000-4000-8000-00000000000a"]!;
    expect(main.hours.openTime).toBe("09:00");
    expect(main.hours.closeTime).toBe("20:00");
    expect(main.hours.weekly.length).toBe(7);
    for (const row of main.hours.weekly) expect(Object.keys(row).sort()).toEqual(["day_of_week", "end_time", "is_day_off", "start_time"]);
    expect(main.bookability).toEqual({ bookable: true });
    expect(info["b0000000-0000-4000-8000-00000000000b"]!.bookability).toEqual({ bookable: false, reason: "no-rooms" });
  });

  it.each(["scope on: hours read fails", "scope on: rooms read fails"])("%s → null, so the browser reads them itself", async (name) => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(SCENARIOS[name]!.replies)));
    const seed = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!.seed;
    expect(seed).not.toBeNull();
    expect(seed!.branchInfo).toBeNull();
  });
});
