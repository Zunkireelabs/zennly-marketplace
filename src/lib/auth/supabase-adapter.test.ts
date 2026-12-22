import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseAdapter } from "./supabase-adapter";

const user = { id: "u1", email: "a@b.co", phoneVerified: false, emailVerified: true };
const reply = (body: unknown) => ({ json: async () => body }) as Response;

let pageshow: (e: { persisted: boolean }) => void;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal("window", {
    addEventListener: (_: string, fn: typeof pageshow) => (pageshow = fn),
  });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

// Resolves the in-flight /api/auth/me call the adapter made on creation.
function pending() {
  let resolve!: (r: Response) => void;
  let reject!: (e: unknown) => void;
  fetchMock.mockReturnValueOnce(new Promise<Response>((res, rej) => ((resolve = res), (reject = rej))));
  return { resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("supabase adapter isReady", () => {
  it("is false while /me is in flight, then true with the user in the same notify", async () => {
    const me = pending();
    const a = createSupabaseAdapter();
    const seen: Array<[boolean, string | undefined]> = [];
    a.onChange(() => seen.push([a.isReady(), a.getUser()?.id]));
    expect(a.isReady()).toBe(false); // AC1
    me.resolve(reply({ ok: true, data: user }));
    await tick();
    expect(seen).toEqual([[true, "u1"]]); // AC2: one notify, never ready with user=null
  });

  it("becomes ready and signed out when /me says ok:false", async () => {
    const me = pending();
    const a = createSupabaseAdapter();
    me.resolve(reply({ ok: false, error: { code: "unavailable", message: "x" } }));
    await tick();
    expect([a.isReady(), a.getUser()]).toEqual([true, null]);
  });

  it("becomes ready and signed out when /me throws", async () => {
    const me = pending();
    const a = createSupabaseAdapter();
    me.reject(new TypeError("offline"));
    await tick();
    expect([a.isReady(), a.getUser()]).toEqual([true, null]); // AC3
  });

  it("becomes ready and signed out on bad JSON", async () => {
    const me = pending();
    const a = createSupabaseAdapter();
    me.resolve({ json: async () => { throw new SyntaxError("bad"); } } as unknown as Response);
    await tick();
    expect([a.isReady(), a.getUser()]).toEqual([true, null]); // AC3
  });

  it("gives up on a hung /me after 8 seconds: ready and signed out", async () => {
    vi.useFakeTimers();
    // Node's AbortSignal.timeout uses an internal timer that fake timers don't drive; same contract, faked clock.
    const timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const c = new AbortController();
      setTimeout(() => c.abort(), ms);
      return c.signal;
    });
    fetchMock.mockImplementationOnce(
      (_: string, init: RequestInit) =>
        new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))),
    );
    const a = createSupabaseAdapter();
    await vi.advanceTimersByTimeAsync(7999);
    expect(a.isReady()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect([a.isReady(), a.getUser()]).toEqual([true, null]); // AC1
    expect(timeout).toHaveBeenCalledWith(8000);
    vi.useRealTimers();
    timeout.mockRestore();
  });

  it("stays ready during a pageshow refresh", async () => {
    pending().resolve(reply({ ok: true, data: user }));
    const a = createSupabaseAdapter();
    await tick();
    const second = pending();
    pageshow({ persisted: true });
    expect(a.isReady()).toBe(true); // AC4: still ready while the second /me is in flight
    second.resolve(reply({ ok: true, data: null }));
    await tick();
    expect([a.isReady(), a.getUser()]).toEqual([true, null]);
  });
});

describe("supabase adapter retry after a timeout (ZMKT-122)", () => {
  // Node's AbortSignal.timeout ignores fake timers; same contract, faked clock (as in the 8 s test above).
  let timeout: { mockRestore(): void };
  beforeEach(() => {
    vi.useFakeTimers();
    timeout = vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const c = new AbortController();
      setTimeout(() => c.abort(), ms);
      return c.signal;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    timeout.mockRestore();
  });
  const hangsUntilAborted = (_: string, init: RequestInit) =>
    new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))));

  it("AC1: after the 8 s abort it is ready and signed out, then the retry's user signs in and listeners fire", async () => {
    fetchMock.mockImplementationOnce(hangsUntilAborted);
    const late = pending();
    const a = createSupabaseAdapter();
    const seen: Array<[boolean, string | undefined]> = [];
    a.onChange(() => seen.push([a.isReady(), a.getUser()?.id]));
    await vi.advanceTimersByTimeAsync(8000);
    expect([a.isReady(), a.getUser()]).toEqual([true, null]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].signal).toBeUndefined(); // no deadline on the retry
    late.resolve(reply({ ok: true, data: user }));
    await vi.advanceTimersByTimeAsync(0);
    expect(a.getUser()).toEqual(user);
    expect(seen).toEqual([[true, undefined], [true, "u1"]]);
  });

  it("AC2: retries at most once: a second hang does not trigger a third call", async () => {
    fetchMock.mockImplementationOnce(hangsUntilAborted);
    pending(); // the retry never answers
    createSupabaseAdapter();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("a failed or empty retry changes nothing", async () => {
    fetchMock.mockImplementationOnce(hangsUntilAborted);
    const late = pending();
    const a = createSupabaseAdapter();
    await vi.advanceTimersByTimeAsync(8000);
    late.reject(new TypeError("offline"));
    await vi.advanceTimersByTimeAsync(0);
    expect([a.isReady(), a.getUser()]).toEqual([true, null]);
  });

  it("AC3: no retry after a server error, bad JSON or being offline", async () => {
    for (const first of [
      () => Promise.resolve(reply({ ok: false, error: { code: "unavailable", message: "x" } })),
      () => Promise.resolve({ json: async () => { throw new SyntaxError("bad"); } } as unknown as Response),
      () => Promise.reject(new TypeError("offline")),
    ]) {
      fetchMock.mockReset();
      fetchMock.mockImplementationOnce(first);
      createSupabaseAdapter();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("AC6: a sign-in while the retry is pending wins over the retry's user", async () => {
    const userB = { ...user, id: "u2", email: "b@b.co" };
    fetchMock.mockImplementationOnce(hangsUntilAborted);
    const late = pending();
    const a = createSupabaseAdapter();
    await vi.advanceTimersByTimeAsync(8000);
    fetchMock.mockResolvedValueOnce(reply({ ok: true, data: userB })); // verifyCode's POST
    await a.verifyCode({ kind: "email", value: "b@b.co" }, "123456");
    late.resolve(reply({ ok: true, data: user }));
    await vi.advanceTimersByTimeAsync(0);
    expect(a.getUser()).toEqual(userB);
  });

  it("AC7: a sign-out while the retry is pending wins over the retry's user", async () => {
    fetchMock.mockImplementationOnce(hangsUntilAborted);
    const late = pending();
    const a = createSupabaseAdapter();
    await vi.advanceTimersByTimeAsync(8000);
    fetchMock.mockResolvedValueOnce(reply({ ok: true, data: null })); // signOut's POST
    await a.signOut();
    late.resolve(reply({ ok: true, data: user }));
    await vi.advanceTimersByTimeAsync(0);
    expect(a.getUser()).toBeNull();
  });
});
