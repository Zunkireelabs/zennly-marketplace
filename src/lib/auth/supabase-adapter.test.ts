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
