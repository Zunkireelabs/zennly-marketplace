import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const getSessionUser = vi.fn();
const providerFind = vi.fn();
const factorFind = vi.fn();
let sameOrigin = true;

vi.mock("@/lib/account/server", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/supabase/api", () => ({ isSameOriginJson: () => sameOrigin, noStore: { "Cache-Control": "no-store" } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    provider: { findUnique: (...a: unknown[]) => providerFind(...a) },
    profile: { findUnique: async () => ({ firstName: "Asha" }) },
    profileFactor: { findMany: (...a: unknown[]) => factorFind(...a) },
  },
}));
const studioStatus = vi.fn();
vi.mock("@/lib/booking/studio-status", () => ({ getStudioStatus: (...a: unknown[]) => studioStatus(...a) }));

import { POST } from "./route";

// The real cancellation email runs; only the network is faked, so "no second email" is proved end to end.
const bookx = vi.fn();
const resend = vi.fn();
let n = 0;
let key: string;

const ROWS = [{ row_index: 0, booking_number: "BK-1", service_name_snapshot: "Lash lift", date: "2026-12-20", start_time: "14:00:00", end_time: "15:00:00" }];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const cancelled = (already = false) => json({ success: true, already_cancelled: already, rows: ROWS, branch: null });
const refused = (code: string, extra: object = {}) => json({ success: false, error_code: code, message: `bookX says ${code}`, ...extra });
const timeout = () => Promise.reject(new DOMException("timed out", "TimeoutError"));

function call(body: unknown = { providerSlug: "samis", bookingNumber: "BK-1", idempotencyKey: key }) {
  return POST(
    new Request("http://localhost/api/booking/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as unknown as NextRequest
  );
}
const emailsAsked = () => bookx.mock.calls.map((c) => JSON.parse(c[0].body).email);
// The email is sent in the background (after() throws outside a request, so it is a plain promise).
const settle = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => {
  key = `7d9f1f0e-2b57-4a39-9c1a-${String(++n).padStart(12, "0")}`;
  sameOrigin = true;
  getSessionUser.mockReset().mockResolvedValue({ id: "user-1", email: "session@example.com" });
  providerFind.mockReset().mockResolvedValue({ engineProviderId: "samis", name: "Sami's" });
  factorFind.mockReset().mockResolvedValue([{ value: "session@example.com" }, { value: "old@example.com" }]);
  studioStatus.mockReset();
  bookx.mockReset().mockImplementation(async () => cancelled());
  resend.mockReset().mockImplementation(async () => json({}));
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => (String(url).startsWith("https://api.resend.com") ? resend(init) : bookx(init, url)));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("BOOK_SPA_FUNCTIONS_URL", "https://engine.example.test/functions/v1");
  vi.stubEnv("BOOK_SPA_SELF_SERVICE_SECRET", "self-secret");
  vi.stubEnv("RESEND_API_KEY", "k");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "");
});

afterEach(async () => {
  await settle();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what is sent to bookX", () => {
  it("the function, the self-service secret, our org slug and a verified email", async () => {
    await call();
    const [init, url] = bookx.mock.calls[0];
    expect(url).toBe("https://engine.example.test/functions/v1/marketplace-cancel-booking");
    expect(init.headers.Authorization).toBe("Bearer self-secret");
    expect(JSON.parse(init.body)).toEqual({ org_slug: "samis", booking_number: "BK-1", email: "session@example.com", idempotency_key: key });
  });

  it("an email or org slug in the request body is ignored", async () => {
    await call({ providerSlug: "samis", bookingNumber: "BK-1", idempotencyKey: key, email: "victim@example.com", org_slug: "other" });
    expect(JSON.parse(bookx.mock.calls[0][0].body)).toMatchObject({ org_slug: "samis", email: "session@example.com" });
  });

  it("does not ask whether the studio is live", async () => {
    expect((await call()).status).toBe(200);
    expect(studioStatus).not.toHaveBeenCalled();
  });
});

describe("guards", () => {
  it("cross-origin: 403, nothing sent", async () => {
    sameOrigin = false;
    const res = await call();
    expect(res.status).toBe(403);
    expect((await res.json()).errorCode).toBe("FORBIDDEN");
    expect(bookx).not.toHaveBeenCalled();
  });

  it("signed out: 401, nothing sent", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(bookx).not.toHaveBeenCalled();
  });

  it.each([{}, { providerSlug: "samis", bookingNumber: "BK-1", idempotencyKey: "not-a-uuid" }, { providerSlug: "samis", idempotencyKey: "7d9f1f0e-2b57-4a39-9c1a-0d0f6f0f8f11" }, null])("bad body %j: 400", async (body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect((await res.json()).errorCode).toBe("INVALID_REQUEST");
    expect(bookx).not.toHaveBeenCalled();
  });

  it.each(["BOOK_SPA_SELF_SERVICE_SECRET", "BOOK_SPA_FUNCTIONS_URL"])("%s missing: SERVER_MISCONFIGURED", async (name) => {
    vi.stubEnv(name, "");
    const res = await call();
    expect(await res.json()).toEqual({ ok: false, errorCode: "SERVER_MISCONFIGURED", message: "Cancelling online is temporarily unavailable. Please contact the studio.", phone: null, cutoffHours: null });
    expect(bookx).not.toHaveBeenCalled();
  });

  it("our database fails before anything is sent: RETRY, still JSON", async () => {
    factorFind.mockRejectedValue(new Error("db down"));
    expect((await (await call()).json()).errorCode).toBe("RETRY");
    expect(bookx).not.toHaveBeenCalled();
  });
});

describe("the verified emails, one at a time", () => {
  it("second email succeeds, with the same key", async () => {
    bookx.mockResolvedValueOnce(refused("BOOKING_NOT_FOUND", { branch: null }));
    expect(await (await call()).json()).toEqual({ ok: true, alreadyCancelled: false });
    expect(emailsAsked()).toEqual(["session@example.com", "old@example.com"]);
    expect(new Set(bookx.mock.calls.map((c) => JSON.parse(c[0].body).idempotency_key)).size).toBe(1);
  });

  it("not yours and doesn't exist are the same answer, byte for byte", async () => {
    bookx.mockImplementation(async () => refused("BOOKING_NOT_FOUND", { branch: { phone: "+9771" }, cutoff_hours: 12, message: "someone else's" }));
    const notYours = await call();
    providerFind.mockResolvedValue(null);
    const noSuchStudio = await call();
    bookx.mockImplementation(async () => refused("BOOKING_NOT_FOUND", { branch: null }));
    providerFind.mockResolvedValue({ engineProviderId: "samis", name: "Sami's" });
    const noSuchBooking = await call({ providerSlug: "samis", bookingNumber: "BK-nope", idempotencyKey: key });
    const bodies = await Promise.all([notYours, noSuchStudio, noSuchBooking].map((r) => r.text()));
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0])).toEqual({ ok: false, errorCode: "BOOKING_NOT_FOUND", message: "We couldn't find this booking. Please contact the studio.", phone: null, cutoffHours: null });
    expect([notYours.status, noSuchStudio.status, noSuchBooking.status]).toEqual([200, 200, 200]);
  });

  it("a timeout on the first email is UNREACHABLE, never 'not found', and the second is not tried", async () => {
    bookx.mockImplementation(timeout);
    expect((await (await call()).json()).errorCode).toBe("UNREACHABLE");
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it("a timeout on the second email, after a not-found, is UNREACHABLE too", async () => {
    bookx.mockResolvedValueOnce(refused("BOOKING_NOT_FOUND")).mockImplementationOnce(timeout);
    expect((await (await call()).json()).errorCode).toBe("UNREACHABLE");
  });

  it.each(["SELF_SERVICE_OFF", "STARTED", "NOT_UPCOMING", "PAID", "LOCKED", "TOO_LATE", "IDEMPOTENCY_KEY_CONFLICT"])("%s stops at once and passes through with phone and hours", async (code) => {
    bookx.mockImplementation(async () => refused(code, { cutoff_hours: 12, branch: { id: "b", name: "Lazimpat", phone: "+97714444444" } }));
    expect(await (await call()).json()).toEqual({ ok: false, errorCode: code, message: `bookX says ${code}`, phone: "+97714444444", cutoffHours: 12 });
    expect(bookx).toHaveBeenCalledTimes(1);
  });
});

describe("a refusal with no message", () => {
  it.each(["TOO_LATE", "PAID"])("%s gets a neutral line, not the not-found one", async (code) => {
    bookx.mockImplementation(async () => json({ success: false, error_code: code }));
    expect(await (await call()).json()).toEqual({ ok: false, errorCode: code, message: "This booking can't be cancelled online. Please contact the studio.", phone: null, cutoffHours: null });
  });
});

describe("RETRY, transport failures and the time budget", () => {
  const retry = () => json({ success: false, error_code: "RETRY" }, 503);

  it("503 RETRY: one more try with the same email and key", async () => {
    bookx.mockResolvedValueOnce(retry());
    expect(await (await call()).json()).toEqual({ ok: true, alreadyCancelled: false });
    expect(bookx).toHaveBeenCalledTimes(2);
    expect(bookx.mock.calls[0][0].body).toBe(bookx.mock.calls[1][0].body);
  });

  it("503 RETRY twice: RETRY, no third try and no second email address", async () => {
    bookx.mockImplementation(async () => retry());
    expect((await (await call()).json()).errorCode).toBe("RETRY");
    expect(bookx).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, { error_code: "UNAUTHORIZED" }, "SERVER_MISCONFIGURED"],
    [400, { error_code: "MISSING_FIELD" }, "SERVER_MISCONFIGURED"],
    [404, { error_code: "ORG_NOT_ENABLED" }, "SERVER_MISCONFIGURED"],
    [404, { code: "NOT_FOUND" }, "SERVER_MISCONFIGURED"],
    [405, { error_code: "METHOD_NOT_ALLOWED" }, "SERVER_MISCONFIGURED"],
    [500, { error_code: "SERVER_MISCONFIGURED" }, "SERVER_MISCONFIGURED"],
    [500, { error_code: "UNEXPECTED_ERROR" }, "UNEXPECTED_ERROR"],
    [502, "<html>bad gateway</html>", "UNREACHABLE"],
    [504, "", "UNREACHABLE"],
    [200, "not json", "UNEXPECTED_ERROR"],
    [200, { hello: 1 }, "UNEXPECTED_ERROR"],
  ])("bookX %i %j → %s", async (status, body, code) => {
    bookx.mockImplementation(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
    const out = await (await call()).json();
    expect(out).toMatchObject({ ok: false, errorCode: code, phone: null, cutoffHours: null });
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it("every try shares one 10 second budget", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const spy = vi.spyOn(AbortSignal, "timeout");
    bookx.mockImplementationOnce(async () => {
      now += 7000;
      return refused("BOOKING_NOT_FOUND");
    });
    await call();
    expect(spy.mock.calls.slice(0, 2).map((c) => c[0])).toEqual([10000, 3000]);
    vi.mocked(Date.now).mockRestore();
  });
});

describe("the cancellation email", () => {
  it("success: one email to the signed-in address", async () => {
    await call();
    await settle();
    expect(resend).toHaveBeenCalledTimes(1);
    expect(JSON.parse(resend.mock.calls[0][0].body)).toMatchObject({ to: ["session@example.com"], subject: "Your booking is cancelled: Lash lift at Sami's" });
  });

  it("a replay of the same key (bookX repeats already_cancelled false) sends no second email", async () => {
    await call();
    await settle();
    expect(await (await call()).json()).toEqual({ ok: true, alreadyCancelled: false });
    await settle();
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("already_cancelled: ok, and no email", async () => {
    bookx.mockImplementation(async () => cancelled(true));
    expect(await (await call()).json()).toEqual({ ok: true, alreadyCancelled: true });
    await settle();
    expect(resend).not.toHaveBeenCalled();
  });

  it("a refusal: no email", async () => {
    bookx.mockImplementation(async () => refused("PAID"));
    await call();
    await settle();
    expect(resend).not.toHaveBeenCalled();
  });

  it("a failed email still answers ok, and is logged", async () => {
    resend.mockImplementation(async () => new Response("nope", { status: 500 }));
    expect(await (await call()).json()).toEqual({ ok: true, alreadyCancelled: false });
    await settle();
    expect(console.error).toHaveBeenCalledWith("booking cancellation email failed:", expect.stringContaining("resend 500"));
  });

  it("the reply doesn't wait for the email", async () => {
    resend.mockImplementation(() => new Promise(() => {}));
    expect(await (await call()).json()).toEqual({ ok: true, alreadyCancelled: false });
  });
});
