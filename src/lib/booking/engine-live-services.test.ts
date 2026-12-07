import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchLiveServices, isLiveServicesCached, resetLiveServicesCache } from "./engine-live-services";
import { SCENARIOS, restPath, scenarioFetch } from "./engine-live-services.fixtures";

const FULL = SCENARIOS["scope on: full studio"].replies;

beforeEach(() => {
  resetLiveServicesCache();
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.example.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("60s live-services cache (ZMKT-41)", () => {
  it("miss reads bookX, a hit within 60s reads nothing, and isLiveServicesCached says so", async () => {
    const fetchMock = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", fetchMock);
    expect(isLiveServicesCached("spa", { scopeToBranches: true })).toBe(false);

    const first = await fetchLiveServices("spa", { scopeToBranches: true });
    const reads = fetchMock.mock.calls.length;
    expect(reads).toBe(6);
    expect(isLiveServicesCached("spa", { scopeToBranches: true })).toBe(true);

    vi.advanceTimersByTime(59_000);
    const second = await fetchLiveServices("spa", { scopeToBranches: true });
    expect(fetchMock.mock.calls.length).toBe(reads);
    expect(second).toEqual(first);
  });

  it("expires after 60s and reads bookX again", async () => {
    const fetchMock = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", fetchMock);
    await fetchLiveServices("spa", { scopeToBranches: true });
    vi.advanceTimersByTime(60_001);
    expect(isLiveServicesCached("spa", { scopeToBranches: true })).toBe(false);
    await fetchLiveServices("spa", { scopeToBranches: true });
    expect(fetchMock.mock.calls.length).toBe(12);
  });

  it("is keyed by studio and by the scope flag", async () => {
    const fetchMock = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", fetchMock);
    await fetchLiveServices("spa", { scopeToBranches: true });
    expect(isLiveServicesCached("spa", { scopeToBranches: false })).toBe(false);
    expect(isLiveServicesCached("other-spa", { scopeToBranches: true })).toBe(false);
    const all = await fetchLiveServices("spa", { scopeToBranches: false });
    expect(fetchMock.mock.calls.length).toBe(7); // one more: the rpc only
    expect(all!.services).toHaveLength(6); // the org-wide list, not the scoped one
  });

  it("a failed read is not cached: the next request asks bookX again", async () => {
    const failing = vi.fn(scenarioFetch({ ...FULL, "rpc/public_get_bookable_services": null }));
    vi.stubGlobal("fetch", failing);
    expect(await fetchLiveServices("spa", { scopeToBranches: true })).toBeNull();
    expect(isLiveServicesCached("spa", { scopeToBranches: true })).toBe(false);

    const ok = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", ok);
    expect(await fetchLiveServices("spa", { scopeToBranches: true })).not.toBeNull();
    expect(ok).toHaveBeenCalled();
  });

  it("a thrown network error is not cached either", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    expect(await fetchLiveServices("spa")).toBeNull();
    expect(isLiveServicesCached("spa")).toBe(false);
  });

  it("missing engine config is not cached", async () => {
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "");
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(FULL)));
    expect(await fetchLiveServices("spa")).toBeNull();
    expect(isLiveServicesCached("spa")).toBe(false);
  });

  it("hands out copies: changing what you got never changes the cache or another caller's copy", async () => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(FULL)));
    const a = (await fetchLiveServices("spa", { scopeToBranches: true }))!;
    const snapshot = structuredClone(a);
    a.services.push({ id: "x", name: "x", category: "x", durations: [1], price: 1, description: "" });
    a.services[0]!.price = 1;
    a.serviceCategories.length = 0;
    a.branchHours![0]!.hours.length = 0;
    a.fromPrice = 0;

    const b = (await fetchLiveServices("spa", { scopeToBranches: true }))!;
    expect(b).toEqual(snapshot);
    expect(b.services).not.toBe(a.services);
    const c = (await fetchLiveServices("spa", { scopeToBranches: true }))!;
    expect(c.services).not.toBe(b.services);
  });
});

describe("the bookX reads overlap (ZMKT-41)", () => {
  it("total ≈ the longest chain (300ms), not the sum of the hops (500ms)", async () => {
    // Every read takes 100ms. Old order: rpc → org → branches → hours∥rooms → links = 500ms.
    // New: rpc → links (200ms) runs beside org → branches → hours∥rooms (300ms).
    const each = Object.fromEntries(Object.keys(FULL).map((p) => [p, 100]));
    const started: Record<string, number> = {};
    const answer = scenarioFetch(FULL, each);
    const t0 = Date.now();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        started[restPath(String(input))] = Date.now() - t0;
        return answer(input);
      })
    );

    let done = false;
    const p = fetchLiveServices("spa", { scopeToBranches: true }).then((v) => {
      done = true;
      return v;
    });
    await vi.advanceTimersByTimeAsync(299);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(await p).not.toBeNull();

    expect(started).toEqual({
      "rpc/public_get_bookable_services": 0,
      organizations: 0,
      branches: 100,
      branch_service_links: 100,
      branch_working_hours: 200,
      rooms: 200,
    });
  });

  it("a slow branch chain no longer delays a failed rpc's answer", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        scenarioFetch({ ...FULL, "rpc/public_get_bookable_services": null }, { organizations: 1000, branches: 1000 })
      )
    );
    let done = false;
    const p = fetchLiveServices("spa", { scopeToBranches: true }).then((v) => {
      done = true;
      return v;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(true);
    expect(await p).toBeNull();
    await vi.advanceTimersByTimeAsync(3000); // let the abandoned chain finish: no unhandled rejection
  });
});
