import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getProviderBookingStatus, getStudioStatus, isBookable, refreshStudioStatus, resetStudioStatusCache, studioStatusCacheState } from "./studio-status";

const fetchMock = vi.fn();
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  resetStudioStatusCache();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers();
  process.env.BOOK_SPA_FUNCTIONS_URL = "https://engine.example.test/functions/v1";
  process.env.BOOK_SPA_MARKETPLACE_SECRET = "test-secret-value";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.BOOK_SPA_FUNCTIONS_URL;
  delete process.env.BOOK_SPA_MARKETPLACE_SECRET;
});

describe("studio status from bookX", () => {
  it("live → bookable, phone passed through", async () => {
    fetchMock.mockResolvedValue(reply(200, { status: "live", phone: "9800000000" }));
    const s = await getStudioStatus("nuad");
    expect(s).toEqual({ status: "live", phone: "9800000000" });
    expect(isBookable(s)).toBe(true);
  });

  it("sends the status action and org slug, secret only in the header", async () => {
    fetchMock.mockResolvedValue(reply(200, { status: "live", phone: null }));
    await getStudioStatus("nuad");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://engine.example.test/functions/v1/marketplace-customer-lookup");
    expect(JSON.parse(init.body)).toEqual({ action: "status", org_slug: "nuad" });
    expect(init.body).not.toContain("test-secret-value");
    expect(init.headers.Authorization).toBe("Bearer test-secret-value");
  });

  it("not_live → not bookable, keeps the phone for the tap-to-call line", async () => {
    fetchMock.mockResolvedValue(reply(200, { status: "not_live", phone: "01-4000000" }));
    const s = await getStudioStatus("nuad");
    expect(s).toEqual({ status: "not_live", phone: "01-4000000" });
    expect(isBookable(s)).toBe(false);
  });

  it("not_found → not bookable", async () => {
    fetchMock.mockResolvedValue(reply(200, { status: "not_found", phone: null }));
    expect(isBookable(await getStudioStatus("ghost"))).toBe(false);
  });

  it.each([
    ["a 500", () => reply(500, { status: "error", error_code: "UNEXPECTED_ERROR" })],
    ["an unknown status word", () => reply(200, { status: "maybe" })],
    ["a garbled body", () => new Response("<html>", { status: 200 })],
  ])("%s → error, not bookable", async (_n, make) => {
    fetchMock.mockResolvedValue(make());
    const s = await getStudioStatus("nuad");
    expect(s.status).toBe("error");
    expect(isBookable(s)).toBe(false);
  });

  it("a network failure → error", async () => {
    fetchMock.mockRejectedValue(new Error("down"));
    expect((await getStudioStatus("nuad")).status).toBe("error");
  });

  it("missing config → error and nothing is sent", async () => {
    delete process.env.BOOK_SPA_MARKETPLACE_SECRET;
    expect((await getStudioStatus("nuad")).status).toBe("error");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an answer is reused for under a minute, then asked again", async () => {
    fetchMock.mockResolvedValue(reply(200, { status: "live", phone: null }));
    await getStudioStatus("nuad");
    await getStudioStatus("nuad");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_001);
    fetchMock.mockResolvedValue(reply(200, { status: "not_live", phone: null }));
    expect((await getStudioStatus("nuad")).status).toBe("not_live");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a failed check is retried after 10 seconds, not a minute", async () => {
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    await getStudioStatus("nuad");
    vi.advanceTimersByTime(10_001);
    fetchMock.mockResolvedValue(reply(200, { status: "live", phone: null }));
    expect((await getStudioStatus("nuad")).status).toBe("live");
  });

  it("a studio with no bookX link is a demo (not_found) without asking bookX", async () => {
    expect((await getProviderBookingStatus(undefined)).status).toBe("not_found");
    expect((await getProviderBookingStatus(null)).status).toBe("not_found");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("stale-while-revalidate for pages (ZMKT-53)", () => {
  const STALE = { allowStale: true };
  const live = () => reply(200, { status: "live", phone: "9800000000" });

  /** A reply we hand over later, so a background ask can be held open. */
  function held() {
    let give!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (give = r)));
    return (r: Response) => give(r);
  }

  async function primeLive() {
    fetchMock.mockResolvedValueOnce(live());
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live");
    fetchMock.mockReset();
  }

  it("fresh hit: no ask", async () => {
    await primeLive();
    vi.advanceTimersByTime(59_999);
    expect(studioStatusCacheState("nuad")).toBe("hit");
    await getStudioStatus("nuad", STALE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stale: answers at once with the old status, asks bookX once in the background, next call sees the new answer", async () => {
    await primeLive();
    const give = held();
    vi.advanceTimersByTime(61_000);
    expect(studioStatusCacheState("nuad")).toBe("stale");
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live"); // bookX hasn't answered
    expect(fetchMock).toHaveBeenCalledTimes(1);

    give(reply(200, { status: "not_live", phone: null })); // a real answer: it replaces "live"
    await vi.advanceTimersByTimeAsync(0);
    expect(studioStatusCacheState("nuad")).toBe("hit");
    expect((await getStudioStatus("nuad", STALE)).status).toBe("not_live");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("5 concurrent stale calls → 1 ask; 5 concurrent misses → 1 ask", async () => {
    await primeLive();
    const give = held();
    vi.advanceTimersByTime(61_000);
    await Promise.all(Array.from({ length: 5 }, () => getStudioStatus("nuad", STALE)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    give(live());
    await vi.advanceTimersByTimeAsync(0);

    fetchMock.mockReset();
    const give2 = held();
    const all = Promise.all(Array.from({ length: 5 }, () => getStudioStatus("other", STALE)));
    give2(live());
    expect((await all).map((s) => s.status)).toEqual(["live", "live", "live", "live", "live"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a 500", () => fetchMock.mockResolvedValueOnce(reply(500, {}))],
    ["an unknown status", () => fetchMock.mockResolvedValueOnce(reply(200, { status: "maybe" }))],
    ["a network failure", () => fetchMock.mockRejectedValueOnce(new Error("down"))],
  ])("a background refresh that ends in error (%s) keeps the good answer", async (_n, fail) => {
    await primeLive();
    fail();
    vi.advanceTimersByTime(90_000);
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(studioStatusCacheState("nuad")).toBe("stale"); // kept, not marked fresh
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live");
  });

  it("an \"error\" answer is never served stale", async () => {
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    expect((await getStudioStatus("nuad", STALE)).status).toBe("error");
    vi.advanceTimersByTime(10_001);
    expect(studioStatusCacheState("nuad")).toBe("miss");
    fetchMock.mockResolvedValueOnce(live());
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live");
  });

  it("over 5 minutes old: waits for a fresh ask", async () => {
    await primeLive();
    const give = held();
    vi.advanceTimersByTime(5 * 60_000);
    expect(studioStatusCacheState("nuad")).toBe("miss");
    let done = false;
    const p = getStudioStatus("nuad", STALE).then((v) => ((done = true), v));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false);
    give(reply(200, { status: "not_found", phone: null }));
    expect((await p).status).toBe("not_found");
  });

  it("strict (the create API's default) at 61s asks bookX again and never answers stale", async () => {
    await primeLive();
    const give = held();
    vi.advanceTimersByTime(61_000);
    let done = false;
    const p = getStudioStatus("nuad").then((v) => ((done = true), v));
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toBe(false); // waiting on bookX, not served from the stale copy
    expect(fetchMock).toHaveBeenCalledTimes(1);
    give(reply(200, { status: "not_live", phone: null }));
    expect((await p).status).toBe("not_live");
  });

  it("strict keeps today's error handling: an error at 61s is returned, not the old live", async () => {
    await primeLive();
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    vi.advanceTimersByTime(61_000);
    expect((await getStudioStatus("nuad")).status).toBe("error");
  });

  it("the pages' helper passes allowStale through", async () => {
    await primeLive();
    held();
    vi.advanceTimersByTime(61_000);
    expect((await getProviderBookingStatus("nuad", STALE)).status).toBe("live");
  });

  it("hands out copies", async () => {
    await primeLive();
    const a = await getStudioStatus("nuad", STALE);
    a.status = "error";
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live");
  });

  it("the warm-up's refreshStudioStatus: an error keeps the good answer, a real answer replaces it", async () => {
    await primeLive();
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    expect((await refreshStudioStatus("nuad")).status).toBe("error");
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live");
    fetchMock.mockResolvedValueOnce(reply(200, { status: "not_found", phone: null }));
    await refreshStudioStatus("nuad");
    expect((await getStudioStatus("nuad")).status).toBe("not_found");
    expect(studioStatusCacheState("nuad")).toBe("hit");
  });

  it("a strict read that fails while a good answer is 2 min old: the caller gets error, the cache keeps live", async () => {
    await primeLive();
    vi.advanceTimersByTime(2 * 60_000);
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    expect((await getStudioStatus("nuad")).status).toBe("error"); // the create API refuses
    expect(studioStatusCacheState("nuad")).toBe("stale");
    expect((await getStudioStatus("nuad", STALE)).status).toBe("live"); // pages keep the good copy
  });

  it("a strict read that fails while the good answer is 6 min old: the error is stored (10s)", async () => {
    await primeLive();
    vi.advanceTimersByTime(6 * 60_000);
    fetchMock.mockResolvedValueOnce(reply(500, {}));
    expect((await getStudioStatus("nuad")).status).toBe("error");
    expect((await getStudioStatus("nuad", STALE)).status).toBe("error");
    expect(fetchMock).toHaveBeenCalledTimes(1); // answered from the stored error
    vi.advanceTimersByTime(10_001);
    expect(studioStatusCacheState("nuad")).toBe("miss");
  });

  it("a stalled response body gives up at 4s: error, in-flight cleared, the next call asks again", async () => {
    await primeLive();
    vi.advanceTimersByTime(2 * 60_000);
    fetchMock.mockImplementation(async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) }));
    let done = false;
    const p = getStudioStatus("nuad").then((v) => ((done = true), v));
    await vi.advanceTimersByTimeAsync(3_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await p).status).toBe("error");
    expect(studioStatusCacheState("nuad")).toBe("stale"); // the good copy is kept

    void getStudioStatus("nuad");
    expect(fetchMock).toHaveBeenCalledTimes(2); // a new ask, not the stalled one
    await vi.advanceTimersByTimeAsync(4_000);
  });
});
