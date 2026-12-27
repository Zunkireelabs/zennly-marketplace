import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchLiveServices, liveServicesCacheState, peekLiveServices, refreshLiveServices, resetLiveServicesCache } from "./engine-live-services";
import { RPC_ROWS, SCENARIOS, restPath, scenarioFetch } from "./engine-live-services.fixtures";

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
  it("miss reads bookX, a hit within 60s reads nothing, and liveServicesCacheState says so", async () => {
    const fetchMock = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", fetchMock);
    expect(liveServicesCacheState("spa", { scopeToBranches: true })).toBe("miss");

    const first = await fetchLiveServices("spa", { scopeToBranches: true });
    const reads = fetchMock.mock.calls.length;
    expect(reads).toBe(7);
    expect(liveServicesCacheState("spa", { scopeToBranches: true })).toBe("hit");

    vi.advanceTimersByTime(59_000);
    const second = await fetchLiveServices("spa", { scopeToBranches: true });
    expect(fetchMock.mock.calls.length).toBe(reads);
    expect(second).toEqual(first);
  });

  it("after 60s it is stale and reads bookX again (in the background, ZMKT-53)", async () => {
    const fetchMock = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", fetchMock);
    await fetchLiveServices("spa", { scopeToBranches: true });
    vi.advanceTimersByTime(60_001);
    expect(liveServicesCacheState("spa", { scopeToBranches: true })).toBe("stale");
    await fetchLiveServices("spa", { scopeToBranches: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock.mock.calls.length).toBe(14);
    expect(liveServicesCacheState("spa", { scopeToBranches: true })).toBe("hit");
  });

  it("is keyed by studio and by the scope flag", async () => {
    const fetchMock = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", fetchMock);
    await fetchLiveServices("spa", { scopeToBranches: true });
    expect(liveServicesCacheState("spa", { scopeToBranches: false })).toBe("miss");
    expect(liveServicesCacheState("other-spa", { scopeToBranches: true })).toBe("miss");
    const all = await fetchLiveServices("spa", { scopeToBranches: false });
    expect(fetchMock.mock.calls.length).toBe(8); // one more: the rpc only
    expect(all!.services).toHaveLength(6); // the org-wide list, not the scoped one
  });

  it("a failed read is not cached: the next request asks bookX again", async () => {
    const failing = vi.fn(scenarioFetch({ ...FULL, "rpc/public_get_bookable_services": null }));
    vi.stubGlobal("fetch", failing);
    expect(await fetchLiveServices("spa", { scopeToBranches: true })).toBeNull();
    expect(liveServicesCacheState("spa", { scopeToBranches: true })).toBe("miss");

    const ok = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", ok);
    expect(await fetchLiveServices("spa", { scopeToBranches: true })).not.toBeNull();
    expect(ok).toHaveBeenCalled();
  });

  it("a thrown network error is not cached either", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    expect(await fetchLiveServices("spa")).toBeNull();
    expect(liveServicesCacheState("spa")).toBe("miss");
  });

  it("missing engine config is not cached", async () => {
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "");
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(FULL)));
    expect(await fetchLiveServices("spa")).toBeNull();
    expect(liveServicesCacheState("spa")).toBe("miss");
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
      "rpc/public_get_online_booking_settings": 0,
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

describe("stale-while-revalidate (ZMKT-53)", () => {
  // Scope off: one bookX call (the rpc) per read, so call counts are reads.
  const OLD = RPC_ROWS;
  const NEW = RPC_ROWS.map((r) => ({ ...r, effective_price_npr: 9999, price_npr: 9999 }));
  const rpcCalls = (m: ReturnType<typeof vi.fn>) =>
    m.mock.calls.filter((c) => restPath(String(c[0])) === "rpc/public_get_bookable_services").length;

  /** A fetch whose rpc reply we control by hand, so a read can be held open. */
  function heldFetch() {
    const pending: ((rows: unknown) => void)[] = [];
    const fn = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.push((rows) =>
            resolve(rows === null ? new Response("", { status: 500 }) : new Response(JSON.stringify(rows), { status: 200 }))
          );
        })
    );
    return { fn, answer: (rows: unknown) => pending.splice(0).forEach((r) => r(rows)) };
  }

  async function primeWith(rows: unknown) {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ "rpc/public_get_bookable_services": rows })));
    const v = await fetchLiveServices("spa");
    expect(v).not.toBeNull();
    return v!;
  }

  it("fresh hit: no fetch", async () => {
    await primeWith(OLD);
    const m = vi.fn(scenarioFetch({ "rpc/public_get_bookable_services": NEW }));
    vi.stubGlobal("fetch", m);
    vi.advanceTimersByTime(59_999);
    await fetchLiveServices("spa");
    expect(m).not.toHaveBeenCalled();
  });

  it("stale: answers with the old copy without waiting on bookX, fires one refresh, next call gets the new value", async () => {
    const old = await primeWith(OLD);
    const h = heldFetch();
    vi.stubGlobal("fetch", h.fn);
    vi.advanceTimersByTime(61_000);

    const got = await fetchLiveServices("spa"); // resolves although bookX hasn't answered
    expect(got).toEqual(old);
    expect(h.fn).toHaveBeenCalledTimes(1);

    h.answer(NEW);
    await vi.advanceTimersByTimeAsync(0);
    const next = await fetchLiveServices("spa");
    expect(next!.services[0]!.price).toBe(9999);
    expect(h.fn).toHaveBeenCalledTimes(1);
  });

  it("5 concurrent stale calls → 1 bookX call", async () => {
    await primeWith(OLD);
    const h = heldFetch();
    vi.stubGlobal("fetch", h.fn);
    vi.advanceTimersByTime(120_000);
    await Promise.all(Array.from({ length: 5 }, () => fetchLiveServices("spa")));
    expect(h.fn).toHaveBeenCalledTimes(1);
    h.answer(NEW);
    await vi.advanceTimersByTimeAsync(0);
  });

  it("5 concurrent misses → 1 bookX call, each gets its own copy", async () => {
    const m = vi.fn(scenarioFetch({ "rpc/public_get_bookable_services": OLD }, { "rpc/public_get_bookable_services": 100 }));
    vi.stubGlobal("fetch", m);
    const all = Promise.all(Array.from({ length: 5 }, () => fetchLiveServices("spa")));
    await vi.advanceTimersByTimeAsync(100);
    const results = await all;
    expect(rpcCalls(m)).toBe(1);
    expect(results.every((r) => r && r.services.length === 6)).toBe(true);
    expect(results[0]).not.toBe(results[1]);
  });

  it.each([
    ["null (HTTP 500)", () => vi.fn(scenarioFetch({ "rpc/public_get_bookable_services": null }))],
    ["a thrown network error", () => vi.fn().mockRejectedValue(new TypeError("fetch failed"))],
  ])("a failed refresh (%s) keeps the old copy", async (_n, make) => {
    const old = await primeWith(OLD);
    const m = make();
    vi.stubGlobal("fetch", m);
    vi.advanceTimersByTime(90_000);
    expect(await fetchLiveServices("spa")).toEqual(old);
    await vi.advanceTimersByTimeAsync(0);
    expect(m).toHaveBeenCalledTimes(1);
    // Still stale (not deleted, not marked fresh): the next view serves it and tries again.
    expect(liveServicesCacheState("spa")).toBe("stale");
    expect(await fetchLiveServices("spa")).toEqual(old);
    await vi.advanceTimersByTimeAsync(0);
    expect(m).toHaveBeenCalledTimes(2);
  });

  it("over 5 minutes old: waits for a fresh read", async () => {
    await primeWith(OLD);
    const h = heldFetch();
    vi.stubGlobal("fetch", h.fn);
    vi.advanceTimersByTime(5 * 60_000);
    expect(liveServicesCacheState("spa")).toBe("miss");
    let done = false;
    const p = fetchLiveServices("spa").then((v) => ((done = true), v));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    h.answer(NEW);
    expect((await p)!.services[0]!.price).toBe(9999);
  });

  it("a stale copy is a clone too: changing it never changes the cache", async () => {
    await primeWith(OLD);
    vi.stubGlobal("fetch", heldFetch().fn);
    vi.advanceTimersByTime(61_000);
    const a = (await fetchLiveServices("spa"))!;
    a.services[0]!.price = 1;
    a.services.length = 0;
    const b = (await fetchLiveServices("spa"))!;
    expect(b.services).toHaveLength(6);
    expect(b.services[0]!.price).not.toBe(1);
  });

  it("the warm-up's refreshLiveServices shares an in-flight read and never drops a good copy", async () => {
    const old = await primeWith(OLD);
    const h = heldFetch();
    vi.stubGlobal("fetch", h.fn);
    vi.advanceTimersByTime(61_000);
    await fetchLiveServices("spa"); // starts the background refresh
    const warm = refreshLiveServices("spa"); // joins it
    expect(h.fn).toHaveBeenCalledTimes(1);
    h.answer(null); // bookX fails
    expect(await warm).toBeNull();
    expect(await fetchLiveServices("spa")).toEqual(old);
  });

  it("refreshLiveServices hands out a copy, and null on failure", async () => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ "rpc/public_get_bookable_services": OLD })));
    const a = (await refreshLiveServices("spa"))!;
    a.services[0]!.price = 1;
    expect((await fetchLiveServices("spa"))!.services[0]!.price).not.toBe(1);
    resetLiveServicesCache();
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ "rpc/public_get_bookable_services": null })));
    expect(await refreshLiveServices("spa")).toBeNull();
  });
});

describe("a stalled response body gives up at the timeout (ZMKT-53 review)", () => {
  /** Headers arrive (200), then the body never does. */
  const stalled = () => vi.fn(async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }) as unknown as Response);

  it.each([
    ["scope off: the rpc body stalls", false, () => stalled()],
    [
      "scope on: a REST body (rooms) stalls",
      true,
      () => {
        const answer = scenarioFetch(FULL);
        return vi.fn(async (input: RequestInfo | URL) =>
          restPath(String(input)) === "rooms"
            ? ({ ok: true, status: 200, json: () => new Promise(() => {}) } as unknown as Response)
            : answer(input)
        );
      },
    ],
  ])("%s → the read ends at 2.5s, the in-flight entry is cleared, the next call reads again", async (_n, scope, make) => {
    const m = make();
    vi.stubGlobal("fetch", m);
    let done = false;
    const p = fetchLiveServices("spa", { scopeToBranches: scope }).then((v) => ((done = true), v));
    await vi.advanceTimersByTimeAsync(2_499);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    const got = await p;
    if (scope) expect(got).not.toBeNull(); // rooms is optional: the page keeps the org-wide list
    else expect(got).toBeNull();

    const before = m.mock.calls.length;
    if (!scope) {
      void fetchLiveServices("spa");
      expect(m.mock.calls.length).toBe(before + 1); // a new read, not the stalled one
      await vi.advanceTimersByTimeAsync(2_500);
    }
  });
});

describe("the studio's cancel setting (ZMKT-112)", () => {
  const PATH = "rpc/public_get_online_booking_settings";
  const on = (h: number) => ({ customer_cancel: { enabled: true, cutoff_hours: h } });
  const read = () => fetchLiveServices("spa", { scopeToBranches: true });

  it.each([
    ["on at 12", on(12), 12],
    ["on at 1", on(1), 1],
    ["on at 0", on(0), 0],
    ["off", { customer_cancel: { enabled: false, cutoff_hours: 12 } }, null],
    ["missing from the reply", {}, null],
    ["a failed read (HTTP 500)", null, null],
  ])("%s → %s", async (_n, reply, expected) => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ ...FULL, [PATH]: reply })));
    expect((await read())!.cancelCutoffHours).toBe(expected);
  });

  it("a network error on it loses nothing else", async () => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(FULL)));
    const good = await read();
    resetLiveServicesCache();
    const without = { ...FULL };
    delete without[PATH];
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(without)));
    expect(await read()).toEqual(good);
  });

  it("slow: services, prices and hours come back when the other reads are done, without waiting for it", async () => {
    const each = Object.fromEntries(Object.keys(FULL).map((p) => [p, 100]));
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ ...FULL, [PATH]: on(12) }, { ...each, [PATH]: 2000 })));
    let done = false;
    const p = read().then((v) => ((done = true), v));
    await vi.advanceTimersByTimeAsync(300);
    expect(done).toBe(true);
    const live = (await p)!;
    expect(live.cancelCutoffHours).toBeNull();
    expect(live.services.length).toBeGreaterThan(0);
    expect(live.fromPrice).toBeGreaterThan(0);
    expect(live.branchHours).not.toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    expect((await read())!.cancelCutoffHours).toBeNull(); // the late answer doesn't change the cached copy
  });

  it("scope off: not read at all", async () => {
    const m = vi.fn(scenarioFetch(FULL));
    vi.stubGlobal("fetch", m);
    await fetchLiveServices("spa");
    expect(m.mock.calls.map((c) => restPath(String(c[0])))).toEqual(["rpc/public_get_bookable_services"]);
  });
});

describe("a half-finished read never replaces a complete copy (ZMKT-191)", () => {
  const SCOPED = { scopeToBranches: true };
  const SETTINGS = "rpc/public_get_online_booking_settings";
  const RPC = "rpc/public_get_bookable_services";
  const on = { customer_cancel: { enabled: true, cutoff_hours: 12 }, customer_reschedule: { enabled: true, cutoff_hours: 6 } };
  const off = { customer_cancel: { enabled: false }, customer_reschedule: { enabled: false } };
  const GOOD = { ...FULL, [SETTINGS]: on };
  const PARTS = ["organizations", "branches", "branch_working_hours", "rooms", "branch_service_links"];

  /** One refresh against these replies; a delayed read past 2.5s is a timeout. */
  async function warm(replies: Record<string, unknown>, delays: Record<string, number> = {}) {
    const m = vi.fn(scenarioFetch(replies, delays));
    vi.stubGlobal("fetch", m);
    const p = refreshLiveServices("spa", SCOPED);
    await vi.advanceTimersByTimeAsync(2_600);
    await p;
    return m;
  }
  const read = () => fetchLiveServices("spa", SCOPED);
  async function prime() {
    await warm(GOOD);
    const good = (await read())!;
    expect(good.seed).not.toBeNull();
    expect(good.cancelCutoffHours).toBe(12);
    return good;
  }

  describe.each(PARTS)("%s", (part) => {
    it.each([
      ["fails", { ...GOOD, [part]: null }, {}],
      ["times out", GOOD, { [part]: 9_000 }],
    ] as const)("%s → the complete copy stays", async (_n, replies, delays) => {
      const good = await prime();
      vi.advanceTimersByTime(61_000);
      await warm(replies, delays); // the warm-up path
      expect(await read()).toEqual(good);
    });

    it("fails with no copy: used for this request, asked again on the next, still there for search", async () => {
      const m = vi.fn(scenarioFetch({ ...GOOD, [part]: null }));
      vi.stubGlobal("fetch", m);
      expect((await read())!.services.length).toBeGreaterThan(0);
      expect(liveServicesCacheState("spa", SCOPED)).toBe("miss");
      expect(peekLiveServices("spa", SCOPED)).not.toBeNull();
      const before = m.mock.calls.length;
      await read();
      expect(m.mock.calls.length).toBeGreaterThan(before);
    });
  });

  it("over 5 minutes old, the complete copy gives way to the half-finished read", async () => {
    await prime();
    vi.advanceTimersByTime(5 * 60_000);
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ ...GOOD, rooms: null })));
    expect((await read())!.seed!.branchInfo).toBeNull();
  });

  it.each([
    ["no services", { [RPC]: [] }],
    ["no links", { branch_service_links: [] }],
    ["no branches", { branches: [] }],
    ["no organization", { organizations: [] }],
  ])("%s is an answer: it replaces the copy and is cached", async (_n, change) => {
    const good = await prime();
    vi.advanceTimersByTime(61_000);
    await warm({ ...GOOD, ...change });
    expect(liveServicesCacheState("spa", SCOPED)).toBe("hit");
    expect(await read()).not.toEqual(good);
  });

  it.each([
    ["slow", on, { [SETTINGS]: 2_000, organizations: 100 }],
    ["HTTP 500", null, {}],
  ] as const)("settings %s: the cancel and reschedule hours are kept, for 5 minutes only", async (_n, reply, delays) => {
    await prime();
    for (let minute = 1; minute <= 4; minute++) {
      vi.advanceTimersByTime(55_000);
      await warm({ ...GOOD, [SETTINGS]: reply }, delays);
      expect((await read())!).toMatchObject({ cancelCutoffHours: 12, rescheduleCutoffHours: 6 });
    }
    vi.advanceTimersByTime(90_000);
    await warm({ ...GOOD, [SETTINGS]: reply }, delays);
    expect((await read())!).toMatchObject({ cancelCutoffHours: null, rescheduleCutoffHours: null });
  });

  it.each([
    ["a complete read", {}],
    ["a half-finished one", { rooms: null }],
  ])("a real off clears the hours, from %s", async (_n, change) => {
    await prime();
    vi.advanceTimersByTime(61_000);
    await warm({ ...GOOD, ...change, [SETTINGS]: off });
    expect((await read())!).toMatchObject({ cancelCutoffHours: null, rescheduleCutoffHours: null });
  });
});
