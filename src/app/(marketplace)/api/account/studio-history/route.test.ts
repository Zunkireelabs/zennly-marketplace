import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const getSessionUser = vi.fn();
const providerFind = vi.fn();
const providerFindMany = vi.fn();
const factorFind = vi.fn();

vi.mock("@/lib/account/server", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/supabase/api", () => ({ isSameOriginJson: () => true, noStore: { "Cache-Control": "no-store" } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    provider: { findUnique: (...a: unknown[]) => providerFind(...a), findMany: (...a: unknown[]) => providerFindMany(...a) },
    profileFactor: { findMany: (...a: unknown[]) => factorFind(...a) },
  },
}));

import { POST } from "./route";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const BOOKING = { booking_number: "BK-1", status: "Completed", service_name_snapshot: "Lash lift" };

function call(body: unknown) {
  return POST(
    new Request("http://localhost/api/account/studio-history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as unknown as NextRequest
  );
}
const lines = (log: ReturnType<typeof vi.spyOn>) => log.mock.calls.map((c) => String(c[0])).filter((l) => l.startsWith("[studio-history]"));

let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue({ id: "user-1", email: "session@example.com" });
  providerFind.mockReset().mockResolvedValue({ engineProviderId: "samis" });
  providerFindMany.mockReset().mockResolvedValue([{ slug: "samis", engineProviderId: "samis" }]);
  factorFind.mockReset().mockResolvedValue([{ value: "old@example.com" }]);
  // session@example.com is answered; old@example.com gets a 500, so it is unreachable.
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) =>
    JSON.parse(String(init.body)).email === "session@example.com" ? json({ found: true, bookings: [BOOKING] }) : json({}, 500)
  );
  vi.stubEnv("BOOK_SPA_FUNCTIONS_URL", "https://engine.example.test/functions/v1");
  vi.stubEnv("BOOK_SPA_MARKETPLACE_SECRET", "secret");
  log = vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("studio-history lookup log", () => {
  it("list shape: one line per studio, shows a partial lookup, holds no email or user id", async () => {
    const res = await call({ providerSlugs: ["samis"] });
    expect(res.status).toBe(200);
    const out = lines(log);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^\[studio-history\] via=list org=samis emails=2 reachable=1\/2 found=true bookings=1 ms=\d+$/);
    expect(out[0]).not.toMatch(/@/);
    expect(out[0]).not.toContain("user");
    expect(out[0]).not.toContain("user-1");
    expect(out[0]).not.toContain("BK-1");
  });

  it("studio shape: via=studio", async () => {
    await call({ providerSlug: "samis" });
    const out = lines(log);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain("via=studio");
    expect(out[0]).toContain("reachable=1/2");
  });
});

describe("studio-history: complete (ZAPP-74)", () => {
  const shapes = [
    ["studio", { providerSlug: "samis" }],
    ["list", { providerSlugs: ["samis"] }],
  ] as const;
  const ask = async (shape: (typeof shapes)[number][0], body: unknown) => {
    const { data } = await (await call(body)).json();
    return shape === "list" ? data.samis : data;
  };
  const answer = (reply: (email: string) => Response) => vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => reply(JSON.parse(String(init.body)).email));
  const found = () => json({ found: true, bookings: [BOOKING] });
  const nothing = { found: false, complete: false, bookings: [], membership: null, packages: [], vouchers: [], totalVisits: 0, referralEarnings: 0 };

  describe.each(shapes)("%s shape", (shape, body) => {
    it("one of two lookups fails: reachable, not complete, the rest as before", async () => {
      expect(await ask(shape, body)).toEqual({ found: true, reachable: true, complete: false, bookings: [BOOKING], membership: null, packages: [], vouchers: [], totalVisits: 1, referralEarnings: 0 });
    });

    it("both answer: reachable and complete", async () => {
      answer(found);
      expect(await ask(shape, body)).toMatchObject({ reachable: true, complete: true });
    });

    it("neither answers: neither", async () => {
      answer(() => json({}, 500));
      expect(await ask(shape, body)).toEqual({ ...nothing, reachable: false });
    });

    it("lookup switched off at the studio: reachable, not complete", async () => {
      answer(() => json({ error_code: "ORG_NOT_ENABLED" }, 404));
      expect(await ask(shape, body)).toEqual({ ...nothing, reachable: true });
    });

    it("an unreadable reply: not complete", async () => {
      answer(() => new Response("<html>"));
      expect(await ask(shape, body)).toEqual({ ...nothing, reachable: false });
    });

    it("no verified email: not complete", async () => {
      getSessionUser.mockResolvedValue({ id: "user-1" });
      factorFind.mockResolvedValue([]);
      expect(await ask(shape, body)).toEqual({ ...nothing, reachable: false });
    });

    it("studio not connected: not complete", async () => {
      providerFind.mockResolvedValue(null);
      providerFindMany.mockResolvedValue([]);
      expect(await ask(shape, body)).toEqual({ ...nothing, reachable: false });
    });

    it("lookup not set up: not complete", async () => {
      vi.stubEnv("BOOK_SPA_MARKETPLACE_SECRET", "");
      expect(await ask(shape, body)).toEqual({ ...nothing, reachable: false });
    });
  });
});
