import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchLiveServices, resetLiveServicesCache } from "./engine-live-services";
import { SCENARIOS, scenarioFetch } from "./engine-live-services.fixtures";

/**
 * ZMKT-41 parity: the parallel reads must give exactly what the old one-after-another reads gave.
 * The snapshot file next to this test was recorded from the OLD fetchLiveServices (before ZMKT-41)
 * over these fixtures, then left untouched: any difference in output fails here.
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
