import { beforeEach, describe, expect, it, vi } from "vitest";

/** ZAPP-14: which failed read is an error, and which answers the app is given. bookX and the studio's reads are faked. */
vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({
  lookup: vi.fn(),
  emails: vi.fn(),
  provider: vi.fn(),
  live: vi.fn(),
  staff: vi.fn(),
  rooms: vi.fn(),
  closed: vi.fn(),
  hours: vi.fn(),
  headcount: vi.fn(),
}));
vi.mock("@/lib/account/studio-lookup-fetch", () => ({ lookupOne: fake.lookup }));
vi.mock("@/lib/account/verified-emails", () => ({ verifiedEmails: fake.emails }));
vi.mock("@/lib/providers-data", () => ({ getProvider: fake.provider }));
vi.mock("./load-provider", () => ({ loadLiveServices: fake.live, applyLive: () => {} }));
vi.mock("./engine-flag", () => ({ isEngineActive: () => true }));
vi.mock("./engine-data", async (original) => ({
  ...(await original<typeof import("./engine-data")>()),
  fetchEngineStaffByService: fake.staff,
  fetchEngineRooms: fake.rooms,
  fetchEngineClosedRanges: fake.closed,
  fetchEngineBranchHours: fake.hours,
  fetchEngineGenderHeadcount: fake.headcount,
}));

import { getNepalToday } from "./engine-availability";
import { readRescheduleTimes } from "./reschedule-times-server";

const BRANCH = "b0000000-0000-0000-0000-000000000001";
const SERVICE = "22222222-2222-2222-2222-222222222222";
const PRO = "33333333-3333-3333-3333-333333333333";
const TOMORROW = new Date(Date.parse(getNepalToday()) + 864e5).toISOString().slice(0, 10);
const ROW = { booking_number: "BK-1", visit_id: "v1", status: "confirmed", date: "2099-01-05", start_time: "10:00:00", end_time: "11:00:00", service_id: SERVICE, therapist_id: null, final_amount: 900, branch: { id: BRANCH } };
const booking = (over: object = {}) => ({ found: true, reachable: true, bookings: [{ ...ROW, ...over }] });

/** What bookX's marketplace-reschedule answers, by action. */
let bookx: Record<string, () => Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const down = () => json({}, 500);
const ask = (staff: string | null = null) => readRescheduleTimes({ id: "u1", email: "a@sample.test" }, { studio: "s", bookingNumber: "BK-1", date: TOMORROW, staff });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("BOOK_SPA_FUNCTIONS_URL", "http://bookx.test");
  vi.stubEnv("BOOK_SPA_SELF_SERVICE_SECRET", "x");
  vi.stubEnv("BOOK_SPA_MARKETPLACE_SECRET", "y");
  bookx = {
    busy_times: () => json({ success: true, rows: [] }),
    branch_busy: () => json({ success: true, rows: [] }),
    open_times: () => json({ success: true, times: ["10:00"] }),
  };
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => bookx[JSON.parse(String(init.body)).action]()));
  fake.emails.mockResolvedValue(["a@sample.test"]);
  fake.lookup.mockResolvedValue(booking());
  fake.provider.mockResolvedValue({ engineProviderId: "org", services: [] });
  fake.live.mockResolvedValue({ seed: { org: { showStaffSelection: true, enableRooms: false }, branches: [{ id: BRANCH, advanceBookingDays: 30, onlineBookingCapacity: null }] } });
  fake.staff.mockResolvedValue({ [SERVICE]: [{ id: PRO, name: "Sita" }] });
  fake.rooms.mockResolvedValue([]);
  fake.closed.mockResolvedValue([]);
  fake.hours.mockResolvedValue({ weekly: [], openTime: "10:00", closeTime: "12:00" });
  fake.headcount.mockResolvedValue({ male: 1, female: 1 });
});

describe("free times for moving a booking", () => {
  it("answers with the times bookX also lists", async () => {
    expect(await ask()).toMatchObject({ ok: true, data: { date: TOMORROW, closed: false, times: ["10:00"] } });
  });

  const failures: [string, () => void][] = [
    ["booking lookup", () => fake.lookup.mockResolvedValue({ found: false, reachable: false, bookings: [] })],
    ["verified emails", () => fake.emails.mockRejectedValue(new Error("db"))],
    ["studio settings", () => fake.live.mockResolvedValue(null)],
    ["staff list", () => fake.staff.mockResolvedValue({ [SERVICE]: null })],
    ["rooms", () => fake.rooms.mockResolvedValue(null)],
    ["closed days", () => fake.closed.mockResolvedValue(null)],
    ["hours", () => fake.hours.mockResolvedValue(null)],
    ["busy_times", () => (bookx.busy_times = down)],
    ["branch_busy", () => (bookx.branch_busy = down)],
  ];
  it.each(failures)("%s fails: an error, never an empty day", async (name, fail) => {
    fail();
    // The route turns a throw into the same 503.
    if (name === "verified emails") await expect(ask()).rejects.toThrow();
    else expect(await ask()).toEqual({ ok: false, status: 503, code: "UNAVAILABLE" });
  });

  it("the headcount fails where staff can't be chosen: an error", async () => {
    fake.live.mockResolvedValue({ seed: { org: { showStaffSelection: false, enableRooms: false }, branches: [{ id: BRANCH }] } });
    fake.headcount.mockResolvedValue(null);
    expect(await ask()).toMatchObject({ status: 503 });
  });

  it("open_times unanswered: our own times, as the website", async () => {
    bookx.open_times = down;
    expect(await ask()).toMatchObject({ ok: true, data: { times: ["10:00", "10:30", "11:00"] } });
  });

  it.each(["open_times", "busy_times"])("%s refused with a reason: the website's code", async (action) => {
    bookx[action] = () => json({ success: false, error_code: "TOO_LATE" });
    expect(await ask()).toEqual({ ok: false, status: 200, code: "TOO_LATE" });
  });

  it("says why a booking can't move", async () => {
    fake.lookup.mockResolvedValue(booking({ reschedule: { can_reschedule: false, reason: "TOO_LATE" } }));
    expect(await ask()).toMatchObject({ code: "TOO_LATE" });
    fake.lookup.mockResolvedValue(booking({ status: "cancelled" }));
    expect(await ask()).toMatchObject({ code: "NOT_UPCOMING" });
    fake.lookup.mockResolvedValue({ found: false, reachable: true, bookings: [] });
    expect(await ask()).toEqual({ ok: false, status: 200, code: "BOOKING_NOT_FOUND" });
  });

  it("refuses a person who can't do the service", async () => {
    expect(await ask("44444444-4444-4444-4444-444444444444")).toMatchObject({ status: 400 });
    expect(await ask(PRO)).toMatchObject({ ok: true });
  });
});
