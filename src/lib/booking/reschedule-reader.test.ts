import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const rooms = vi.fn();
vi.mock("./engine-data", async (orig) => ({ ...(await orig<typeof import("./engine-data")>()), fetchEngineRooms: (...a: unknown[]) => rooms(...a) }));

import { createRescheduleReader } from "./reschedule-reader";

const reply = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;
let calls: Record<string, unknown>[];
let answer: (body: Record<string, unknown>) => Response | Promise<Response>;
const fetchImpl = (async (url: string, init: RequestInit) => {
  expect(url).toBe("/api/booking/reschedule");
  const body = JSON.parse(String(init.body));
  calls.push(body);
  return answer(body);
}) as unknown as typeof fetch;
const reader = () => createRescheduleReader("sami", "ZB-1", fetchImpl);

beforeEach(() => {
  calls = [];
  rooms.mockResolvedValue([{ id: "r1", capacity: 1 }]);
  answer = () => reply({ ok: true, data: [] });
});

describe("reschedule reader (ZMKT-125)", () => {
  it("busy_times: every body names the studio and the booking, and a long range goes in chunks", async () => {
    const row = (d: string) => ({ therapist_id: "t1", busy_date: d, start_time: "10:00:00", duration_minutes: 60 });
    answer = (b) => reply({ ok: true, data: [row(String(b.startDate))] });
    const got = await reader().therapistWindow("org", "b1", "2026-12-17", "2027-01-30");
    expect(calls).toHaveLength(2);
    expect(calls.every((c) => c.studio === "sami" && c.bookingNumber === "ZB-1" && c.action === "busy_times" && c.branchId === "b1")).toBe(true);
    expect(calls.map((c) => [c.startDate, c.endDate])).toEqual([["2026-12-17", "2027-01-08"], ["2027-01-09", "2027-01-30"]]);
    expect(got).toHaveLength(2);
  });

  it("busy_times: one chunk that fails makes the whole read null (unknown must never look free)", async () => {
    let n = 0;
    answer = () => (n++ === 1 ? reply({ ok: false, code: "RETRY" }, false) : reply({ ok: true, data: [] }));
    expect(await reader().therapistWindow("org", "b1", "2026-12-17", "2027-01-30")).toBeNull();
  });

  it("branch_busy: sends service and duration together or not at all; rooms stay the public read; no_staff rows become starts", async () => {
    answer = () =>
      reply({
        ok: true,
        data: [
          { booking_date: "2026-12-18", start_time: "10:00:00", duration_minutes: 60, room_id: "r1", therapist_gender: null, gender_preference: null, counts_as_online_capacity: true },
          { booking_date: "2026-12-18", start_time: "11:00:00", source: "no_staff" },
        ],
      });
    const r = reader();
    const win = await r.branchWindow("b1", "2026-12-17", "2026-12-18", { serviceId: "s1", durationMinutes: 60 });
    expect(calls[0]).toMatchObject({ action: "branch_busy", branchId: "b1", serviceId: "s1", durationMinutes: 60 });
    expect(win?.rooms).toEqual([{ id: "r1", capacity: 1 }]);
    expect(win?.bookings).toHaveLength(1);
    expect(win?.noStaffStarts.has("2026-12-18|11:00")).toBe(true);

    calls = [];
    await r.branchWindow("b1", "2026-12-17", "2026-12-18", { serviceId: "s1" });
    expect("serviceId" in calls[0] || "durationMinutes" in calls[0]).toBe(false);
  });

  it("branch_busy: rooms that can't be read make it null", async () => {
    rooms.mockResolvedValue(null);
    expect(await reader().branchWindow("b1", "2026-12-17", "2026-12-18", {})).toBeNull();
  });

  it("open_times: rows and step go to the route; only HH:MM strings count", async () => {
    answer = () => reply({ ok: true, data: { times: ["10:00", "10:30"] } });
    expect(await reader().openTimes("org", "b1", "2026-12-18", [{ serviceId: "s1", therapistId: null }], 30)).toEqual(["10:00", "10:30"]);
    expect(calls[0]).toMatchObject({ action: "open_times", branchId: "b1", date: "2026-12-18", rows: [{ serviceId: "s1", therapistId: null }], stepMin: 30 });
    answer = () => reply({ ok: true, data: { times: ["10:00", "soon"] } });
    expect(await reader().openTimes("org", "b1", "2026-12-18", [], 30)).toBeNull();
  });

  it("a network error, a 401 or a refusal is null, never an empty list", async () => {
    answer = () => reply({ ok: false, code: "BOOKING_NOT_FOUND" }, false);
    expect(await reader().openTimes("org", "b1", "2026-12-18", [], 30)).toBeNull();
    const down = createRescheduleReader("sami", "ZB-1", (async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch);
    expect(await down.therapistWindow("org", "b1", "2026-12-17", "2026-12-18")).toBeNull();
  });
});
