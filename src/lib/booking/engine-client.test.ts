import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENGINE_TIMEOUT_MS, engineFetch } from "./engine-client";

/** ZMKT-55: browser reads from bookX get 7s each (body included) and one more try. */

/** Headers arrive, then the body never does. */
const stalled = () => new Response(new ReadableStream({ start() {} }), { status: 200 });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("engineFetch", () => {
  it("passes a normal answer through, body and status intact", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('[{"id":1}]', { status: 200, headers: { "content-type": "application/json" } })));
    const res = await engineFetch("https://e.test/rest/v1/x");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(await res.json()).toEqual([{ id: 1 }]);
  });

  it("a stalled body gives up at 7s, is tried once more, then fails at 14s", async () => {
    const f = vi.fn(async () => stalled());
    vi.stubGlobal("fetch", f);
    let outcome: string | null = null;
    const p = engineFetch("https://e.test/rest/v1/x").then(
      () => (outcome = "ok"),
      (e: Error) => (outcome = e.message)
    );
    await vi.advanceTimersByTimeAsync(ENGINE_TIMEOUT_MS - 1);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f).toHaveBeenCalledTimes(2); // the one retry
    expect(outcome).toBeNull();
    await vi.advanceTimersByTimeAsync(ENGINE_TIMEOUT_MS);
    await p;
    expect(outcome).toMatch(/timed out after 7000ms/);
    expect(f).toHaveBeenCalledTimes(2); // never a third
  });

  it("a network error is tried once more; the second answer is used", async () => {
    const f = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const res = await engineFetch("https://e.test/rest/v1/x");
    expect(await res.json()).toEqual([]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it.each([400, 401, 404, 500, 503])("an HTTP %i is returned as it is, never retried", async (status) => {
    const f = vi.fn(async () => new Response('{"message":"no"}', { status }));
    vi.stubGlobal("fetch", f);
    const res = await engineFetch("https://e.test/rest/v1/x", { method: "POST" });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ message: "no" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("a 204 (no body) passes through", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect((await engineFetch("https://e.test/rest/v1/x")).status).toBe(204);
  });

  it("the caller's abort reaches the request and is not retried", async () => {
    const seen: AbortSignal[] = [];
    const f = vi.fn((_: unknown, init?: RequestInit) => {
      seen.push(init!.signal!);
      return new Promise<Response>((_, reject) => init!.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    });
    vi.stubGlobal("fetch", f);
    const caller = new AbortController();
    const p = engineFetch("https://e.test/rest/v1/x", { signal: caller.signal });
    caller.abort();
    await expect(p).rejects.toThrow(/aborted/);
    expect(seen[0]!.aborted).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
