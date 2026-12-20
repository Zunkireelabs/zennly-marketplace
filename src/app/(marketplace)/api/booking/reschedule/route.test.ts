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

import { createMover } from "@/lib/account/reschedule";
import { createRescheduleReader } from "@/lib/booking/reschedule-reader";
import { POST } from "./route";

// The real reschedule email runs; only the network is faked, so "no second email" is proved end to end.
const bookx = vi.fn();
const lookup = vi.fn(); // bookX's marketplace-customer-lookup: the booking as it is now (ZMKT-137)
const resend = vi.fn();
let n = 0;
let key: string;
let userId: string;

const BRANCH = "11111111-1111-4111-8111-111111111111";
const SERVICE = "22222222-2222-4222-8222-222222222222";
const PRO = "33333333-3333-4333-8333-333333333333";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const timeout = () => Promise.reject(new DOMException("timed out", "TimeoutError"));

// The booking as the lookup shows it: far ahead, so it is always upcoming. MOVE() asks for another day, so by default it is a real change.
const ROW = {
  booking_number: "BK-20261220-0007",
  visit_id: "55555555-5555-4555-8555-555555555555",
  status: "confirmed",
  date: "2099-01-05",
  start_time: "10:00:00",
  end_time: "11:00:00",
  service_id: SERVICE,
  therapist_id: PRO,
  final_amount: 900,
};
const found = (...rows: object[]) => json({ found: true, bookings: rows.length ? rows : [ROW] });
const SAME = () => ({ ...MOVE(), newDate: "2099-01-05", newStart: "10:00" });

// Bodies as bookX's docs/reschedule-move-wrappers.md gives them.
const MOVED = {
  success: true,
  replayed: false,
  booking_number: "BK-20261222-0003",
  previous_booking_number: "BK-20261220-0007",
  visit_id: "44444444-4444-4444-8444-444444444444",
  start: "2026-12-22T10:30:00+05:45",
  end: "2026-12-22T11:30:00+05:45",
  professional: { id: PRO, name: "Asha" },
  services: [{ name: "Haircut", start: "2026-12-22T10:30:00+05:45", professional: "Asha" }],
  price: { old: 900, new: 900, changed: false },
  moves_left: 1,
};
const moved = (over: object = {}) => json({ ...MOVED, ...over });
const refused = (code: string, extra: object = {}) => json({ success: false, error_code: code, message: `bookX says ${code}`, ...extra });
const retry = () => json({ success: false, error_code: "RETRY", message: "Busy, please try again." }, 503);

const MOVE = () => ({
  studio: "samis",
  bookingNumber: "BK-20261220-0007",
  action: "move",
  key,
  newDate: "2026-12-22",
  newStart: "10:30",
  professionalId: PRO,
  expectedPrice: 900,
  expectedStarts: ["2026-12-20T10:00"],
});
const BUSY = (over: object = {}) => ({ studio: "samis", bookingNumber: "BK-1", action: "busy_times", branchId: BRANCH, startDate: "2026-12-17", endDate: "2026-12-20", ...over });

function call(body: unknown = MOVE()) {
  return POST(
    new Request("http://localhost/api/booking/reschedule", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) as unknown as NextRequest
  );
}
const sent = () => bookx.mock.calls.map((c) => JSON.parse(c[0].body));
const emailsAsked = () => sent().map((b) => b.email);
const settle = () => new Promise((r) => setTimeout(r, 30));

beforeEach(() => {
  n++;
  key = `7d9f1f0e-2b57-4a39-9c1a-${String(n).padStart(12, "0")}`;
  userId = `user-${n}`; // the rate limit and the once-guard are per user, and live as long as the process
  sameOrigin = true;
  getSessionUser.mockReset().mockResolvedValue({ id: userId, email: "session@example.com" });
  providerFind.mockReset().mockResolvedValue({ engineProviderId: "samis", name: "Sami's" });
  factorFind.mockReset().mockResolvedValue([{ value: "session@example.com" }, { value: "old@example.com" }]);
  bookx.mockReset().mockImplementation(async () => moved());
  resend.mockReset().mockImplementation(async () => json({}));
  lookup.mockReset().mockImplementation(async () => found());
  vi.stubGlobal("fetch", (url: string, init: RequestInit) =>
    String(url).startsWith("https://api.resend.com") ? resend(init) : String(url).endsWith("/marketplace-customer-lookup") ? lookup(init, url) : bookx(init, url)
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("RESCHEDULE_ENABLED", "on");
  vi.stubEnv("BOOK_SPA_FUNCTIONS_URL", "https://engine.example.test/functions/v1");
  vi.stubEnv("BOOK_SPA_SELF_SERVICE_SECRET", "self-secret");
  vi.stubEnv("BOOK_SPA_MARKETPLACE_SECRET", "lookup-secret");
  vi.stubEnv("RESEND_API_KEY", "k");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "");
});

afterEach(async () => {
  await settle();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("AC1 the switch and the guards", () => {
  it.each([undefined, "", "off", "ON", "true"])("RESCHEDULE_ENABLED=%j: 404 RESCHEDULE_OFF before anything else", async (v) => {
    vi.stubEnv("RESCHEDULE_ENABLED", v as string);
    const res = await call();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ ok: false, code: "RESCHEDULE_OFF" });
    expect(getSessionUser).not.toHaveBeenCalled();
    expect(bookx).not.toHaveBeenCalled();
  });

  it("cross-origin: 403, nothing sent", async () => {
    sameOrigin = false;
    expect((await call()).status).toBe(403);
    expect(bookx).not.toHaveBeenCalled();
  });

  it("signed out: 401, nothing sent", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(bookx).not.toHaveBeenCalled();
  });

  it.each([
    ["no body", null],
    ["an unknown action", { ...BUSY(), action: "cancel" }],
    ["a move without a key", { ...MOVE(), key: undefined }],
    ["a move key that is not a uuid", { ...MOVE(), key: "abc" }],
    ["a bad time", { ...MOVE(), newStart: "25:00" }],
    ["a negative price", { ...MOVE(), expectedPrice: -1 }],
    ["no expected starts", { ...MOVE(), expectedStarts: [] }],
    ["a read with a bad date", BUSY({ startDate: "2026-13-01" })],
    ["open_times with no rows", { studio: "samis", bookingNumber: "BK-1", action: "open_times", branchId: BRANCH, date: "2026-12-20", rows: [] }],
  ])("%s: 400 BAD_INPUT, nothing sent", async (_, body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("BAD_INPUT");
    expect(bookx).not.toHaveBeenCalled();
  });

  it.each(["BOOK_SPA_SELF_SERVICE_SECRET", "BOOK_SPA_FUNCTIONS_URL"])("%s missing: UNAVAILABLE 503, nothing sent", async (name) => {
    vi.stubEnv(name, "");
    const res = await call();
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("UNAVAILABLE");
    expect(bookx).not.toHaveBeenCalled();
  });

  it("our database fails before anything is sent: UNAVAILABLE", async () => {
    factorFind.mockRejectedValue(new Error("db down"));
    expect((await (await call()).json()).code).toBe("UNAVAILABLE");
    expect(bookx).not.toHaveBeenCalled();
  });

  it("a studio we don't know is the same answer as a booking that isn't theirs", async () => {
    providerFind.mockResolvedValue(null);
    const res = await call();
    expect([res.status, await res.json()]).toEqual([200, { ok: false, code: "BOOKING_NOT_FOUND" }]);
    expect(bookx).not.toHaveBeenCalled();
  });
});

// ZMKT-124: bookX's own ids (branch, service, professional) are Postgres uuids but not always RFC v1-v8: staging's Lazimpat
// branch is b0000000-0000-0000-0000-000000000001. Our own idempotency key is a real v4 and stays strict.
describe("ids from bookX are accepted in their 8-4-4-4-12 shape", () => {
  const ODD = "b0000000-0000-0000-0000-000000000001";
  const OPEN = (over: object = {}) => ({ studio: "samis", bookingNumber: "BK-1", action: "open_times", branchId: BRANCH, date: "2026-12-20", rows: [{ serviceId: SERVICE, therapistId: PRO }], ...over });
  it.each([
    ["busy_times branchId", BUSY({ branchId: ODD })],
    ["branch_busy branchId and serviceId", BUSY({ action: "branch_busy", branchId: ODD, serviceId: ODD })],
    ["open_times branchId", OPEN({ branchId: ODD })],
    ["open_times serviceId and therapistId", OPEN({ rows: [{ serviceId: ODD, therapistId: ODD }] })],
    ["a move's professionalId", () => ({ ...MOVE(), professionalId: ODD })],
  ])("%s: not a 400, and it is sent to bookX", async (_, body) => {
    const res = await call(typeof body === "function" ? body() : body); // MOVE() reads the per-test key, so it is built inside the test
    expect(res.status).not.toBe(400);
    expect(bookx).toHaveBeenCalled();
  });

  it.each([
    ["busy_times branchId", BUSY({ branchId: "b000000g-0000-0000-0000-000000000001" })],
    ["branch_busy serviceId", BUSY({ action: "branch_busy", serviceId: "not-an-id" })],
    ["open_times therapistId", OPEN({ rows: [{ serviceId: SERVICE, therapistId: "b0000000-0000-0000-0000-00000000001" }] })],
    ["a move's professionalId", () => ({ ...MOVE(), professionalId: "xyz" })],
  ])("%s that is not a uuid shape is still 400, nothing sent", async (_, body) => {
    const res = await call(typeof body === "function" ? body() : body);
    expect(res.status).toBe(400);
    expect(bookx).not.toHaveBeenCalled();
  });

  it("our own move key still has to be a real uuid", async () => {
    expect((await call({ ...MOVE(), key: "b0000000-0000-0000-0000-000000000001" })).status).toBe(400);
    expect(bookx).not.toHaveBeenCalled();
  });
});

describe("AC1 the verified emails, one at a time", () => {
  it("an email or org slug in the request is ignored; the slug comes from engineProviderId", async () => {
    providerFind.mockResolvedValue({ engineProviderId: "sbal-real", name: "Sami's" });
    await call({ ...MOVE(), email: "victim@example.com", org_slug: "other" });
    expect(sent()[0]).toMatchObject({ org_slug: "sbal-real", email: "session@example.com" });
    expect(providerFind).toHaveBeenCalledWith({ where: { slug: "samis" }, select: { engineProviderId: true, name: true } });
  });

  it("BOOKING_NOT_FOUND moves on to the next email, with the same key", async () => {
    bookx.mockResolvedValueOnce(refused("BOOKING_NOT_FOUND"));
    expect((await (await call()).json()).ok).toBe(true);
    expect(emailsAsked()).toEqual(["session@example.com", "old@example.com"]);
    expect(new Set(sent().map((b) => b.idempotency_key)).size).toBe(1);
  });

  it("not found under every email: one answer, 200", async () => {
    bookx.mockImplementation(async () => refused("BOOKING_NOT_FOUND"));
    const res = await call();
    expect([res.status, await res.json()]).toEqual([200, { ok: false, code: "BOOKING_NOT_FOUND" }]);
    expect(emailsAsked()).toEqual(["session@example.com", "old@example.com"]);
  });

  it.each(["TIME_GONE", "PAID", "TOO_LATE"])("%s stops at once: the next email is not tried", async (code) => {
    bookx.mockImplementation(async () => refused(code));
    expect((await (await call()).json()).code).toBe(code);
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it("a lost reply on the first email never reads as not found, and the second is not tried", async () => {
    bookx.mockImplementation(timeout);
    const res = await call();
    expect(await res.json()).toEqual({ ok: false });
    expect(emailsAsked()).toEqual(["session@example.com", "session@example.com"]);
  });

  it("a timeout on the second email, after a not-found, is lost too", async () => {
    bookx.mockResolvedValueOnce(refused("BOOKING_NOT_FOUND")).mockImplementation(timeout);
    expect(await (await call()).json()).toEqual({ ok: false });
  });
});

describe("AC2 what is sent to bookX", () => {
  it("the move: the function, the secret, snake_case fields", async () => {
    await call();
    const [init, url] = bookx.mock.calls[0];
    expect(url).toBe("https://engine.example.test/functions/v1/marketplace-reschedule");
    expect(init.headers.Authorization).toBe("Bearer self-secret");
    expect(JSON.parse(init.body)).toEqual({
      action: "move",
      org_slug: "samis",
      booking_number: "BK-20261220-0007",
      email: "session@example.com",
      idempotency_key: key,
      new_date: "2026-12-22",
      new_start: "10:30",
      professional_id: PRO,
      expected_price: 900,
      expected_starts: ["2026-12-20T10:00"],
    });
  });

  it("a move with 'any' (professionalId null) sends professional_id null", async () => {
    await call({ ...MOVE(), professionalId: null });
    expect(sent()[0].professional_id).toBeNull();
  });

  it("busy_times", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: [] }));
    await call(BUSY());
    expect(sent()[0]).toEqual({ action: "busy_times", org_slug: "samis", booking_number: "BK-1", email: "session@example.com", branch_id: BRANCH, start_date: "2026-12-17", end_date: "2026-12-20" });
  });

  it("branch_busy, with and without a service", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "branch_busy", rows: [] }));
    await call(BUSY({ action: "branch_busy", serviceId: SERVICE, durationMinutes: 60 }));
    await call(BUSY({ action: "branch_busy" }));
    expect(sent()[0]).toMatchObject({ action: "branch_busy", service_id: SERVICE, duration_minutes: 60, start_date: "2026-12-17", end_date: "2026-12-20" });
    expect(sent()[1]).not.toHaveProperty("service_id");
    expect(sent()[1]).not.toHaveProperty("duration_minutes");
  });

  it("open_times", async () => {
    bookx.mockImplementation(async () => json({ success: true, times: ["09:00", "09:30"] }));
    const res = await call({ studio: "samis", bookingNumber: "BK-1", action: "open_times", branchId: BRANCH, date: "2026-12-20", rows: [{ serviceId: SERVICE, therapistId: null }], stepMin: 15 });
    expect(sent()[0]).toEqual({
      action: "open_times",
      org_slug: "samis",
      booking_number: "BK-1",
      email: "session@example.com",
      branch_id: BRANCH,
      date: "2026-12-20",
      rows: [{ service_id: SERVICE, therapist_id: null }],
      step_min: 15,
    });
    expect(await res.json()).toEqual({ ok: true, data: { times: ["09:00", "09:30"] } });
  });

  it("the reads answer {ok:true, data} in the rows' own shape", async () => {
    const rows = [{ therapist_id: PRO, busy_date: "2026-12-18", start_time: "10:00:00", duration_minutes: 60, source: "booking" }];
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows }));
    expect(await (await call(BUSY())).json()).toEqual({ ok: true, data: rows });
  });

  it("a read reply that is not a list is lost, never 'nothing busy'", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times" }));
    expect(await (await call(BUSY())).json()).toEqual({ ok: false });
  });
});

describe("AC3 every answer, as the contract says", () => {
  it.each([
    "RESCHEDULE_OFF", "TOO_LATE", "NOT_UPCOMING", "STARTED", "ALREADY_CANCELLED", "LOCKED", "PAID", "MOVE_LIMIT", "DATE_TIME_ONLY",
    "TIME_GONE", "TOO_FAR_AHEAD", "PRICE_CHANGED", "BOOKING_CHANGED", "IDEMPOTENCY_KEY_CONFLICT", "BAD_INPUT",
  ])("200 %s passes through", async (code) => {
    bookx.mockImplementation(async () => refused(code));
    const res = await call();
    expect([res.status, await res.json()]).toEqual([200, { ok: false, code }]);
  });

  it("the extras are renamed and carried", async () => {
    bookx.mockResolvedValueOnce(refused("TOO_LATE", { deadline: "2026-12-19T10:00:00+05:45" }));
    expect(await (await call()).json()).toEqual({ ok: false, code: "TOO_LATE", deadline: "2026-12-19T10:00:00+05:45" });
    bookx.mockResolvedValueOnce(refused("PRICE_CHANGED", { new_price: 1000, old_price: 900 }));
    expect(await (await call()).json()).toEqual({ ok: false, code: "PRICE_CHANGED", newPrice: 1000, oldPrice: 900 });
    bookx.mockResolvedValueOnce(refused("BOOKING_CHANGED", { current_starts: ["2026-12-20T11:00"] }));
    expect(await (await call()).json()).toEqual({ ok: false, code: "BOOKING_CHANGED", currentStarts: ["2026-12-20T11:00"] });
    bookx.mockResolvedValueOnce(refused("BAD_INPUT", { field: "professional_id" }));
    expect(await (await call()).json()).toEqual({ ok: false, code: "BAD_INPUT", field: "professional_id" });
  });

  it("an extra of the wrong type is dropped, not passed on", async () => {
    bookx.mockResolvedValueOnce(refused("PRICE_CHANGED", { new_price: "1000", old_price: null, current_starts: [1], deadline: 5 }));
    expect(await (await call()).json()).toEqual({ ok: false, code: "PRICE_CHANGED" });
  });

  it("404 ORG_NOT_ENABLED → RESCHEDULE_OFF", async () => {
    bookx.mockImplementation(async () => json({ success: false, error_code: "ORG_NOT_ENABLED" }, 404));
    expect(await (await call()).json()).toEqual({ ok: false, code: "RESCHEDULE_OFF" });
  });

  it.each([
    [404, { code: "NOT_FOUND" }, "UNAVAILABLE", 503],
    [404, "<html>", "UNAVAILABLE", 503],
    [400, { error_code: "MISSING_FIELD", message: "x" }, "BAD_INPUT", 400],
    [401, { error_code: "UNAUTHORIZED" }, "UNAVAILABLE", 503],
    [200, { success: false, error_code: "SOMETHING_NEW" }, "UNAVAILABLE", 503],
  ])("bookX %i %j → %s (HTTP %i)", async (status, body, code, httpStatus) => {
    bookx.mockImplementation(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
    const res = await call();
    expect([res.status, await res.json()]).toEqual([httpStatus, { ok: false, code }]);
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  // ZMKT-132: a 5xx on a write can't prove nothing changed, so a move answers like a lost reply; a read has nothing to lose.
  it.each([{ error_code: "UNEXPECTED_ERROR" }, { error_code: "SERVER_MISCONFIGURED" }])("a move with bookX 500 %j: a body with no code (can't tell), asked once", async (body) => {
    bookx.mockImplementation(async () => json(body, 500));
    const res = await call();
    expect([res.status, await res.json()]).toEqual([502, { ok: false }]);
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["busy_times", () => BUSY()],
    ["branch_busy", () => BUSY({ action: "branch_busy" })],
    ["open_times", () => ({ studio: "samis", bookingNumber: "BK-1", action: "open_times", branchId: BRANCH, date: "2026-12-22", rows: [{ serviceId: SERVICE, therapistId: null }] })],
  ])("a read (%s) with bookX 500 stays UNAVAILABLE", async (_, body) => {
    bookx.mockImplementation(async () => json({ error_code: "UNEXPECTED_ERROR" }, 500));
    const res = await call(body());
    expect([res.status, await res.json()]).toEqual([503, { ok: false, code: "UNAVAILABLE" }]);
  });

  it("a move with bookX 401 stays UNAVAILABLE", async () => {
    bookx.mockImplementation(async () => json({ error_code: "UNAUTHORIZED" }, 401));
    expect((await (await call()).json()).code).toBe("UNAVAILABLE");
  });

  it.each([
    ["200 not JSON", () => new Response("hello", { status: 200 })],
    ["200 with no success flag", () => json({ hello: 1 })],
    ["405", () => json({ error_code: "METHOD_NOT_ALLOWED" }, 405)],
  ])("%s: a body with no code (lost)", async (_, answer) => {
    bookx.mockImplementation(async () => answer());
    const res = await call();
    expect([res.status, await res.json()]).toEqual([502, { ok: false }]);
  });

  it("503 RETRY then success: one more try with the SAME key and body", async () => {
    bookx.mockResolvedValueOnce(retry());
    expect((await (await call()).json()).ok).toBe(true);
    expect(bookx).toHaveBeenCalledTimes(2);
    expect(bookx.mock.calls[0][0].body).toBe(bookx.mock.calls[1][0].body);
    expect(sent()[1].idempotency_key).toBe(key);
  });

  it("503 RETRY twice: RETRY with HTTP 503, no third try, no second email address", async () => {
    bookx.mockImplementation(async () => retry());
    const res = await call();
    expect([res.status, await res.json()]).toEqual([503, { ok: false, code: "RETRY" }]);
    expect(bookx).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["a hang", () => timeout()],
    ["a dropped connection", () => Promise.reject(new TypeError("fetch failed"))],
    ["a 502", () => new Response("", { status: 502 })],
    ["a 504", () => new Response("", { status: 504 })],
  ])("%s then the replay (replayed: true): the move, same request, one email", async (_, first) => {
    bookx.mockImplementationOnce(async () => first()).mockImplementationOnce(async () => moved({ replayed: true }));
    expect((await (await call()).json()).ok).toBe(true);
    expect(bookx).toHaveBeenCalledTimes(2);
    expect(bookx.mock.calls[1][0].body).toBe(bookx.mock.calls[0][0].body);
    await settle();
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("both tries lost: HTTP 502 and a body with no code", async () => {
    bookx.mockImplementation(async () => new Response("", { status: 504 }));
    const res = await call();
    expect([res.status, await res.json()]).toEqual([502, { ok: false }]);
    expect(bookx).toHaveBeenCalledTimes(2);
  });

  it("every try shares one budget: 6 s, then what is left of 10 s (reads: 4.2 s of 7 s)", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const spy = vi.spyOn(AbortSignal, "timeout");
    bookx.mockImplementation(async () => refused("TIME_GONE")); // no email: its own 4 s timer would be in the list
    bookx.mockImplementationOnce(async () => {
      now += 7000;
      return refused("BOOKING_NOT_FOUND");
    });
    await call();
    expect(spy.mock.calls.slice(0, 2).map((c) => c[0])).toEqual([6000, 3000]);
    spy.mockClear();
    bookx.mockImplementationOnce(async () => {
      now += 5000;
      return refused("BOOKING_NOT_FOUND");
    });
    await call(BUSY());
    expect(spy.mock.calls.slice(0, 2).map((c) => c[0])).toEqual([4200, 2000]);
    vi.mocked(Date.now).mockRestore();
  });
});

describe("ZMKT-137 a move to the day, time and person the booking already has", () => {
  const emailsSent = async () => {
    await settle();
    return resend.mock.calls.length;
  };
  const refusedAsNoChange = async (body: unknown) => {
    const res = await call(body);
    expect([res.status, await res.json()]).toEqual([200, { ok: false, code: "NO_CHANGE" }]);
    expect(bookx).not.toHaveBeenCalled(); // no move asked of bookX
    expect(await emailsSent()).toBe(0); // and no email
  };

  it("the same day, time and named professional: NO_CHANGE", async () => {
    await refusedAsNoChange(SAME());
  });

  it("Any on both sides (null and null): NO_CHANGE", async () => {
    lookup.mockImplementation(async () => found({ ...ROW, therapist_id: null }));
    await refusedAsNoChange({ ...SAME(), professionalId: null });
  });

  it("date_time_only (a combo): the person is always sent null, so the same day and time is NO_CHANGE", async () => {
    const second = { ...ROW, booking_number: "BK-20261220-0008", start_time: "11:00:00", end_time: "12:00:00", therapist_id: "66666666-6666-4666-8666-666666666666" };
    lookup.mockImplementation(async () => found({ ...ROW, reschedule: { can_reschedule: true, mode: "date_time_only" } }, second));
    await refusedAsNoChange({ ...SAME(), professionalId: null, expectedStarts: ["2099-01-05T10:00", "2099-01-05T11:00"] });
  });

  it("the lookup is asked with the marketplace secret, for the verified email, and is never cached", async () => {
    await call(SAME());
    const [init, url] = lookup.mock.calls[0];
    expect(url).toBe("https://engine.example.test/functions/v1/marketplace-customer-lookup");
    expect(init.headers.Authorization).toBe("Bearer lookup-secret");
    expect(init.cache).toBe("no-store");
    expect(JSON.parse(init.body)).toEqual({ org_slug: "samis", email: "session@example.com" });
  });

  it("a real change of day still moves, with its email", async () => {
    expect((await (await call(MOVE())).json()).ok).toBe(true);
    expect(bookx).toHaveBeenCalledTimes(1);
    expect(await emailsSent()).toBe(1);
  });

  it("the same day and time with a different professional still moves", async () => {
    expect((await (await call({ ...SAME(), professionalId: "66666666-6666-4666-8666-666666666666" })).json()).ok).toBe(true);
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["named → Any", PRO, null],
    ["Any → named", null, PRO],
  ])("the same day and time, %s: still moves", async (_, was, now) => {
    lookup.mockImplementation(async () => found({ ...ROW, therapist_id: was }));
    expect((await (await call({ ...SAME(), professionalId: now })).json()).ok).toBe(true);
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it("the same day, another time: still moves", async () => {
    expect((await (await call({ ...SAME(), newStart: "10:30" })).json()).ok).toBe(true);
  });

  it("the read is fresh each time: a booking staff moved elsewhere is NOT refused when the customer picks its old time", async () => {
    await refusedAsNoChange(SAME()); // shown at 10:00: the customer's pick is the booking
    bookx.mockClear();
    lookup.mockImplementation(async () => found({ ...ROW, start_time: "14:00:00", end_time: "15:00:00" })); // staff moved it to 14:00
    bookx.mockImplementation(async () => refused("BOOKING_CHANGED", { current_starts: ["2099-01-05T14:00"] }));
    const res = await call({ ...SAME(), key: "7d9f1f0e-2b57-4a39-9c1a-ffffffffffff" });
    expect(await res.json()).toMatchObject({ ok: false, code: "BOOKING_CHANGED" }); // bookX decides; we did not refuse it
    expect(bookx).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("an OLD booking number (a retry of a move that went through) is not checked: bookX replays it, with its email", async () => {
    lookup.mockImplementation(async () => found({ ...ROW, booking_number: "BK-20261222-0003", previous_booking_number: "BK-20261220-0007", date: "2026-12-22", start_time: "10:30:00" }));
    bookx.mockImplementation(async () => moved({ replayed: true }));
    expect((await (await call({ ...MOVE(), newDate: "2026-12-22", newStart: "10:30" })).json()).ok).toBe(true);
    expect(bookx).toHaveBeenCalledTimes(1);
    expect(await emailsSent()).toBe(1);
  });

  it("a booking the lookup does not show for one email goes on to bookX (not found), and the next email's read is then checked", async () => {
    lookup.mockResolvedValueOnce(json({ found: false, bookings: [] })).mockImplementationOnce(async () => found()); // email 2 shows it at the picked time
    bookx.mockResolvedValueOnce(refused("BOOKING_NOT_FOUND"));
    const res = await call(SAME());
    expect([res.status, await res.json()]).toEqual([200, { ok: false, code: "NO_CHANGE" }]);
    expect(emailsAsked()).toEqual(["session@example.com"]); // bookX was asked once, for email 1; email 2 stopped at its read
    expect(lookup.mock.calls.map((c) => JSON.parse(c[0].body).email)).toEqual(["session@example.com", "old@example.com"]);
    expect(await emailsSent()).toBe(0);
  });

  it.each([
    ["a 500", () => new Response("", { status: 500 })],
    ["not JSON", () => new Response("oops", { status: 200 })],
    ["a network error", () => Promise.reject(new TypeError("fetch failed"))],
  ])("the lookup fails (%s): the guard is skipped and bookX is asked; its replayed:true comes back ok, with the email", async (_, answer) => {
    lookup.mockImplementation(async () => answer());
    bookx.mockImplementation(async () => moved({ replayed: true }));
    const res = await call(SAME());
    expect([res.status, (await res.json()).ok]).toEqual([200, true]);
    expect(bookx).toHaveBeenCalledTimes(1);
    expect(await emailsSent()).toBe(1);
    const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logged).toContain("skipping the no-change check");
    expect(logged).not.toContain("lookup-secret");
  });

  it("a lost reply, then the retry (same key, old number) while the lookup is down: bookX replays it, one email, and bookX's own refusal still passes through", async () => {
    bookx.mockImplementation(async () => timeout()); // the move went through at bookX, but no reply came back (both tries)
    const first = await call(MOVE());
    expect([first.status, await first.json()]).toEqual([502, { ok: false }]);
    bookx.mockReset().mockImplementation(async () => moved({ replayed: true }));
    lookup.mockImplementation(async () => new Response("", { status: 500 }));
    const retry = await call(MOVE()); // same key
    expect((await retry.json()).moved.replayed).toBe(true);
    expect(JSON.parse(bookx.mock.calls[0][0].body).idempotency_key).toBe(key);
    expect(await emailsSent()).toBe(1);
    bookx.mockImplementation(async () => refused("BOOKING_CHANGED", { current_starts: ["2099-01-05T14:00"] }));
    expect(await (await call({ ...MOVE(), key: "7d9f1f0e-2b57-4a39-9c1a-eeeeeeeeeeee" })).json()).toMatchObject({ ok: false, code: "BOOKING_CHANGED" });
  });

  describe("a lookup that hangs", () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
    afterEach(() => vi.useRealTimers());

    // answers: "silent" = nothing ever arrives; "stalled body" = the headers arrive, the body never finishes (until aborted).
    it.each(["silent", "stalled body"])("%s: given up at 3 s, from the move's own 10 s, and then bookX is asked", async (kind) => {
      let signal!: AbortSignal;
      const hangs = (init: RequestInit) => new Promise<never>((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
      lookup.mockImplementation((init: RequestInit) => {
        signal = init.signal!;
        return kind === "silent" ? hangs(init) : Promise.resolve({ ok: true, status: 200, json: () => hangs(init) });
      });
      const pending = call(SAME());
      await vi.advanceTimersByTimeAsync(2900);
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      expect(signal.aborted).toBe(true);
      const res = await pending;
      expect([res.status, (await res.json()).ok]).toEqual([200, true]);
      expect(bookx).toHaveBeenCalledTimes(1);
    });
  });

  it("the lookup's time comes out of the move's budget, and the first try gives way so the retry still fits", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const spy = vi.spyOn(AbortSignal, "timeout");
    lookup.mockImplementationOnce(async () => {
      now += 3000; // a slow lookup
      return found();
    });
    bookx.mockImplementation(async () => refused("TIME_GONE"));
    await call(MOVE());
    // 10 s - 3 s = 7 s left: the first try is 4.7 s (not 6 s), so 2.3 s of waiting and trying again still fit.
    expect(spy.mock.calls[0][0]).toBe(4700);
    vi.mocked(Date.now).mockRestore();
  });

  it("without BOOK_SPA_MARKETPLACE_SECRET a move is refused (fail closed), logged without the secret, and the reads still work", async () => {
    vi.stubEnv("BOOK_SPA_MARKETPLACE_SECRET", "");
    const res = await call(MOVE());
    expect([res.status, await res.json()]).toEqual([503, { ok: false, code: "UNAVAILABLE" }]);
    expect(bookx).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
    const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logged).toContain("BOOK_SPA_MARKETPLACE_SECRET is not set");
    expect(logged).not.toContain("lookup-secret");
    bookx.mockImplementation(async () => json({ success: true, rows: [] }));
    expect((await (await call(BUSY())).json()).ok).toBe(true);
  });

  it("a read action never asks the lookup", async () => {
    bookx.mockImplementation(async () => json({ success: true, rows: [] }));
    await call(BUSY());
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe("AC4 the move succeeds", () => {
  it("is Moved in the contract's shape", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      moved: {
        bookingNumber: "BK-20261222-0003",
        previousBookingNumber: "BK-20261220-0007",
        start: "2026-12-22T10:30:00+05:45",
        end: "2026-12-22T11:30:00+05:45",
        professional: { id: PRO, name: "Asha" },
        services: [{ name: "Haircut", start: "2026-12-22T10:30:00+05:45", professional: "Asha" }],
        price: { old: 900, new: 900, changed: false },
        movesLeft: 1,
        replayed: false,
      },
    });
  });

  it("'Any professional': null id and name, and a service with no professional", async () => {
    bookx.mockImplementation(async () => moved({ professional: { id: null, name: null }, services: [{ name: "Haircut", start: "2026-12-22T10:30:00+05:45", professional: null }], price: { old: 900, new: 1000, changed: true } }));
    const out = await (await call({ ...MOVE(), professionalId: null })).json();
    expect(out.moved.professional).toEqual({ id: null, name: null });
    expect(out.moved.services[0].professional).toBeNull();
    expect(out.moved.price).toEqual({ old: 900, new: 1000, changed: true });
  });

  it("replayed: true is carried", async () => {
    bookx.mockImplementation(async () => moved({ replayed: true }));
    expect((await (await call()).json()).moved.replayed).toBe(true);
  });

  it.each([
    ["no booking number", { booking_number: undefined }],
    ["no price", { price: undefined }],
    ["no services", { services: undefined }],
    ["a price that is not a number", { price: { old: "900", new: "900", changed: false } }],
    ["no moves_left", { moves_left: undefined }],
  ])("a success that is not whole (%s) is lost, never guessed", async (_, over) => {
    bookx.mockImplementation(async () => moved(over));
    const res = await call();
    expect([res.status, await res.json()]).toEqual([502, { ok: false }]);
    await settle();
    expect(resend).not.toHaveBeenCalled();
  });
});

describe("AC5 a read cut at bookX's 1,000-row cap is never passed on as complete", () => {
  const row = (date: string, i: number) => ({ therapist_id: PRO, busy_date: date, start_time: "10:00:00", duration_minutes: 30 + i, source: "booking" });
  const span = (b: { start_date: string; end_date: string }) => Math.round((Date.parse(b.end_date) - Date.parse(b.start_date)) / 864e5) + 1;

  it("a long range at the cap is read again in halves and joined", async () => {
    // bookX cuts at 1,000: any range over 8 days "has more than 1,000" and answers the first 1,000 only.
    bookx.mockImplementation(async (init: RequestInit) => {
      const b = JSON.parse(init.body as string);
      const days = span(b);
      return json({ success: true, action: "busy_times", rows: Array.from({ length: days > 8 ? 1000 : days }, (_, i) => row(b.start_date, i)) });
    });
    const res = await call(BUSY({ startDate: "2026-12-01", endDate: "2026-12-30" }));
    const out = await res.json();
    expect(out.ok).toBe(true);
    // 30 days → 15 + 15 → 7 + 8 each → every leaf is under the cap: 30 rows in all, not the cut 1,000.
    expect(out.data).toHaveLength(30);
    const asked = sent().map((b) => [b.start_date, b.end_date]);
    expect(asked.slice(0, 3)).toEqual([["2026-12-01", "2026-12-30"], ["2026-12-01", "2026-12-15"], ["2026-12-16", "2026-12-30"]]);
    // The halves tile the range: no day twice, none missing.
    const leaves = asked.filter(([s, e]) => span({ start_date: s, end_date: e }) <= 8);
    expect(leaves.reduce((sum, [s, e]) => sum + span({ start_date: s, end_date: e }), 0)).toBe(30);
  });

  it("branch_busy splits too, and keeps its service", async () => {
    bookx.mockImplementation(async (init: RequestInit) => {
      const b = JSON.parse(init.body as string);
      return json({ success: true, action: "branch_busy", rows: Array.from({ length: span(b) > 1 ? 1000 : 1 }, (_, i) => row(b.start_date, i)) });
    });
    const out = await (await call(BUSY({ action: "branch_busy", serviceId: SERVICE, durationMinutes: 60, endDate: "2026-12-18" }))).json();
    expect(out.data).toHaveLength(2);
    expect(sent().every((b) => b.service_id === SERVICE && b.duration_minutes === 60)).toBe(true);
  });

  it("999 rows is complete: no split", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: Array.from({ length: 999 }, (_, i) => row("2026-12-17", i)) }));
    expect((await (await call(BUSY())).json()).data).toHaveLength(999);
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it("a single day still at 1,000: UNAVAILABLE, not a list", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: Array.from({ length: 1000 }, (_, i) => row("2026-12-17", i)) }));
    const res = await call(BUSY({ endDate: "2026-12-17" }));
    expect([res.status, await res.json()]).toEqual([503, { ok: false, code: "UNAVAILABLE" }]);
    expect(bookx).toHaveBeenCalledTimes(1);
  });

  it("one half failing fails the whole read", async () => {
    let i = 0;
    bookx.mockImplementation(async () => (i++ === 0 ? json({ success: true, action: "busy_times", rows: Array.from({ length: 1000 }, () => row("2026-12-17", 0)) }) : new Response("", { status: 504 })));
    const out = await (await call(BUSY())).json();
    expect(out).toEqual({ ok: false });
  });
});

describe("AC6 the rate limit", () => {
  it("reads: the 121st in a minute is 429 RATE_LIMITED and never reaches bookX", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: [] }));
    for (let i = 0; i < 120; i++) expect((await call(BUSY())).status).toBe(200);
    const res = await call(BUSY());
    expect([res.status, await res.json()]).toEqual([429, { ok: false, code: "RATE_LIMITED" }]);
    expect(bookx).toHaveBeenCalledTimes(120);
  });

  it("moves: the 11th in 10 minutes is 429, and a read still works", async () => {
    bookx.mockImplementation(async () => refused("TIME_GONE"));
    for (let i = 0; i < 10; i++) expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(429);
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: [] }));
    expect((await call(BUSY())).status).toBe(200);
  });

  it("reads and moves are counted apart, and one customer never uses up another's", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: [] }));
    for (let i = 0; i < 120; i++) await call(BUSY());
    expect((await call(BUSY())).status).toBe(429);
    bookx.mockImplementation(async () => refused("TIME_GONE"));
    expect((await call()).status).toBe(200); // a move: its own count
    getSessionUser.mockResolvedValue({ id: `${userId}-other`, email: "other@example.com" });
    expect((await call(BUSY())).status).toBe(200);
  });

  it("the window slides: after a minute reads work again", async () => {
    let now = 5_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: [] }));
    for (let i = 0; i < 120; i++) await call(BUSY());
    expect((await call(BUSY())).status).toBe(429);
    now += 60_001;
    expect((await call(BUSY())).status).toBe(200);
    vi.mocked(Date.now).mockRestore();
  });

  it("a request refused for its shape does not count", async () => {
    for (let i = 0; i < 130; i++) await call({ nope: true });
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: [] }));
    expect((await call(BUSY())).status).toBe(200);
  });
});

describe("AC7 the email", () => {
  const sentMail = () => JSON.parse(resend.mock.calls[0][0].body) as { to: string[]; subject: string; html: string; text: string };

  it("a move: one email, with Was and Now", async () => {
    await call();
    await settle();
    expect(resend).toHaveBeenCalledTimes(1);
    const mail = sentMail();
    expect(mail.to).toEqual(["session@example.com"]);
    expect(mail.subject).toBe("Your booking has been rescheduled: Haircut at Sami's");
    expect(mail.text).toContain("Was: Sun 20 Dec 2026, 10:00 AM (Booking no. BK-20261220-0007, NPR 900)");
    expect(mail.text).toContain("Now: Tue 22 Dec 2026, 10:30 AM (Booking no. BK-20261222-0003, NPR 900)");
    expect(mail.text).toContain("With: Asha");
    expect(mail.html).toContain("Your booking has been rescheduled, Asha");
    expect(resend.mock.calls[0][0].headers["Idempotency-Key"]).toBe(`booking-reschedule:${userId}:${key}`);
  });

  it("no professional: 'Any available professional'; a new price is the new one", async () => {
    bookx.mockImplementation(async () => moved({ professional: { id: null, name: null }, price: { old: 900, new: 1000, changed: true } }));
    await call({ ...MOVE(), professionalId: null });
    await settle();
    expect(sentMail().text).toContain("With: Any available professional");
    expect(sentMail().text).toContain("Was: Sun 20 Dec 2026, 10:00 AM (Booking no. BK-20261220-0007, NPR 900)");
    expect(sentMail().text).toContain("(Booking no. BK-20261222-0003, NPR 1,000)");
  });

  it("a visit lists every service; Was is the earliest expected start", async () => {
    bookx.mockImplementation(async () =>
      moved({
        services: [
          { name: "Haircut", start: "2026-12-22T10:30:00+05:45", professional: "Asha" },
          { name: "Colour", start: "2026-12-22T11:30:00+05:45", professional: null },
        ],
      })
    );
    await call({ ...MOVE(), expectedStarts: ["2026-12-20T11:00", "2026-12-20T10:00"] });
    await settle();
    const { text, subject } = sentMail();
    expect(subject).toContain("2 services");
    expect(text).toContain("Was: Sun 20 Dec 2026, 10:00 AM");
    expect(text).toContain("10:30 AM Haircut with Asha");
    expect(text).toContain("11:30 AM Colour");
    expect(text).not.toContain("Colour with");
  });

  it("replayed: true alone (our first reply was lost earlier) still sends the email, once", async () => {
    bookx.mockImplementation(async () => moved({ replayed: true }));
    await call();
    await settle();
    expect(resend).toHaveBeenCalledTimes(1);
    expect(sentMail().subject).toContain("rescheduled");
  });

  it("the same key twice, replayed false then true: exactly one email", async () => {
    await call();
    bookx.mockImplementation(async () => moved({ replayed: true }));
    await call();
    await settle();
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it.each(["TIME_GONE", "PRICE_CHANGED", "BOOKING_NOT_FOUND"])("a %s refusal sends nothing", async (code) => {
    bookx.mockImplementation(async () => refused(code));
    await call();
    await settle();
    expect(resend).not.toHaveBeenCalled();
  });

  it("the reads send nothing", async () => {
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows: [] }));
    await call(BUSY());
    await settle();
    expect(resend).not.toHaveBeenCalled();
  });

  it("Resend fails on the first send, then the same move is asked again: the customer gets exactly one email", async () => {
    resend.mockImplementationOnce(async () => json({}, 500));
    await call();
    await settle();
    await call();
    await settle();
    expect(resend).toHaveBeenCalledTimes(2);
    expect(await Promise.all(resend.mock.results.map((r) => r.value)).then((r) => r.filter((x) => x.ok).length)).toBe(1);
  });

  it("the same move twice sends one email (once-key)", async () => {
    await call();
    await call();
    await settle();
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("a failing mail service never changes the answer", async () => {
    resend.mockImplementation(async () => json({}, 500));
    const res = await call();
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });

  it("the answer does not wait for the email", async () => {
    resend.mockImplementation(() => new Promise(() => {}));
    expect((await call()).status).toBe(200);
  });
});

describe("the screens read these answers the way they were built to", () => {
  const through = (async (url: string, init: RequestInit) =>
    POST(new Request(`http://localhost${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: init.body as string }) as unknown as NextRequest)) as unknown as typeof fetch;
  const ask = () =>
    createMover(() => key, through).move({
      studio: "samis",
      bookingNumber: "BK-20261220-0007",
      newDate: "2026-12-22",
      newStart: "10:30",
      professionalId: PRO,
      expectedPrice: 900,
      expectedStarts: ["2026-12-20T10:00"],
    });

  it("moved", async () => expect((await ask()).kind).toBe("moved"));

  it.each(["TIME_GONE", "PRICE_CHANGED", "TOO_FAR_AHEAD", "TOO_LATE", "MOVE_LIMIT", "BOOKING_CHANGED", "IDEMPOTENCY_KEY_CONFLICT"])("%s is a refusal", async (code) => {
    bookx.mockImplementation(async () => refused(code));
    expect(await ask()).toMatchObject({ kind: "refused", refusal: { code } });
  });

  it("a bookX 404 ORG_NOT_ENABLED is a refusal: RESCHEDULE_OFF", async () => {
    bookx.mockImplementation(async () => json({ success: false, error_code: "ORG_NOT_ENABLED" }, 404));
    expect(await ask()).toMatchObject({ kind: "refused", refusal: { code: "RESCHEDULE_OFF" } });
  });

  it("the switch off (our 404) is a refusal: RESCHEDULE_OFF", async () => {
    vi.stubEnv("RESCHEDULE_ENABLED", "off");
    expect(await ask()).toMatchObject({ kind: "refused", refusal: { code: "RESCHEDULE_OFF" } });
  });

  it("a bad request from bookX (400) is a refusal", async () => {
    bookx.mockImplementation(async () => json({ success: false, error_code: "MISSING_FIELD" }, 400));
    expect((await ask()).kind).toBe("refused");
  });

  it.each([
    ["503 RETRY twice", () => retry(), "RETRY"],
    ["bookX 401", () => json({ error_code: "UNAUTHORIZED" }, 401), "UNAVAILABLE"],
    ["bookX 404 without a code", () => json({}, 404), "UNAVAILABLE"],
  ])("%s: 'again' with %s", async (_, answer, code) => {
    bookx.mockImplementation(async () => answer());
    expect(await ask()).toEqual({ kind: "again", code });
  });

  it("the rate limit: 'again' RATE_LIMITED", async () => {
    bookx.mockImplementation(async () => refused("TIME_GONE"));
    for (let i = 0; i < 10; i++) await call();
    expect(await ask()).toEqual({ kind: "again", code: "RATE_LIMITED" });
  });

  it.each([
    ["a timeout", () => timeout()],
    ["a 502", () => new Response("", { status: 502 })],
    ["a 504", () => new Response("", { status: 504 })],
    ["a bookX 500", () => json({ error_code: "UNEXPECTED_ERROR" }, 500)],
    ["a success that is not whole", () => moved({ price: undefined })],
  ])("%s on both tries: 'unconfirmed', so the screen keeps its key", async (_, answer) => {
    bookx.mockImplementation(async () => answer());
    expect((await ask()).kind).toBe("unconfirmed");
  });

  it("signed out is 'signed-out'", async () => {
    getSessionUser.mockResolvedValue(null);
    expect((await ask()).kind).toBe("signed-out");
  });

  it("the reader gets the rows, the times, and null for anything else", async () => {
    const reader = createRescheduleReader("samis", "BK-1", through);
    const rows = [{ therapist_id: PRO, busy_date: "2026-12-18", start_time: "10:00:00", duration_minutes: 60, source: "booking" }];
    bookx.mockImplementation(async () => json({ success: true, action: "busy_times", rows }));
    expect(await reader.therapistWindow("samis", BRANCH, "2026-12-17", "2026-12-20")).toEqual(rows);
    bookx.mockImplementation(async () => json({ success: true, times: ["09:00", "09:30"] }));
    expect(await reader.openTimes("samis", BRANCH, "2026-12-20", [{ serviceId: SERVICE, therapistId: null }], 30)).toEqual(["09:00", "09:30"]);
    bookx.mockImplementation(async () => refused("BOOKING_NOT_FOUND"));
    expect(await reader.therapistWindow("samis", BRANCH, "2026-12-17", "2026-12-20")).toBeNull();
  });
});
