import { beforeEach, describe, expect, it, vi } from "vitest";
import { computeSoloSlots } from "./engine-availability";

// A fake of the one thing engine-data talks to: the anon engine client.
const rpc = vi.fn();
const from = vi.fn();
let client: { rpc: typeof rpc; from: typeof from } | null = null;
vi.mock("./engine-client", () => ({ getEngineClient: () => client }));

import { closedDatesToRanges, fetchEngineAvailabilityWindow, fetchEngineBranchHours, fetchEngineClosedRanges, fetchEngineTherapistWindow } from "./engine-data";

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
  client = { rpc, from };
});

describe("closedDatesToRanges", () => {
  it("collapses consecutive days into one range", () => {
    expect(closedDatesToRanges(["2026-11-24", "2026-11-25", "2026-11-26"])).toEqual([
      { startDate: "2026-11-24", endDate: "2026-11-26" },
    ]);
  });

  it("keeps separate ranges for separate gaps", () => {
    expect(closedDatesToRanges(["2026-11-24", "2026-11-26"])).toEqual([
      { startDate: "2026-11-24", endDate: "2026-11-24" },
      { startDate: "2026-11-26", endDate: "2026-11-26" },
    ]);
  });

  it("joins across a month and a year boundary", () => {
    expect(closedDatesToRanges(["2026-11-30", "2026-12-01"])).toEqual([{ startDate: "2026-11-30", endDate: "2026-12-01" }]);
    expect(closedDatesToRanges(["2026-12-31", "2027-01-01"])).toEqual([{ startDate: "2026-12-31", endDate: "2027-01-01" }]);
  });

  it("sorts unsorted input and ignores duplicates", () => {
    expect(closedDatesToRanges(["2026-11-26", "2026-11-24", "2026-11-24", "2026-11-25"])).toEqual([
      { startDate: "2026-11-24", endDate: "2026-11-26" },
    ]);
  });

  it("empty in, empty out", () => {
    expect(closedDatesToRanges([])).toEqual([]);
  });
});

describe("fetchEngineClosedRanges reads the anon-callable RPC, not the locked-down table", () => {
  it("calls public_get_closed_dates with the branch and window, and never reads manual_blocks", async () => {
    rpc.mockResolvedValue({ data: [{ closed_date: "2026-11-24" }], error: null });
    const out = await fetchEngineClosedRanges("branch-1", "2026-11-23", "2026-12-23");
    expect(rpc).toHaveBeenCalledWith("public_get_closed_dates", {
      p_branch_id: "branch-1",
      p_start: "2026-11-23",
      p_end: "2026-12-23",
    });
    expect(from).not.toHaveBeenCalled();
    expect(out).toEqual([{ startDate: "2026-11-24", endDate: "2026-11-24" }]);
  });

  it("a day the RPC returns as closed → no slots offered (end to end)", async () => {
    rpc.mockResolvedValue({ data: [{ closed_date: "2026-11-24" }], error: null });
    const closedRanges = await fetchEngineClosedRanges("branch-1", "2026-11-23", "2026-11-25");
    const [mon, tue] = computeSoloSlots({
      dates: ["2026-11-23", "2026-11-24"],
      rooms: [{ id: "r", capacity: 1 }],
      bookings: [],
      therapistWindowRows: null,
      therapistWindowError: false,
      therapistFilter: null,
      durationMinutes: 60,
      genderPreference: "no-preference",
      enableRooms: true,
      therapistCounts: { male: 1, female: 1 },
      closedRanges,
      hours: { weekly: [], openTime: "09:00:00", closeTime: "17:00:00" },
      onlineCapacity: null,
      now: new Date("2026-01-01T00:00:00Z"),
    });
    expect(mon.slots.length).toBeGreaterThan(0);
    expect(tue.slots).toEqual([]);
    expect(tue.closedReason).toBe("closed-date");
  });

  it("an RPC error is 'unknown' (null), never 'open' ([])", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await fetchEngineClosedRanges("b", "2026-11-23", "2026-12-23")).toBeNull();
  });

  it("no engine client configured → null", async () => {
    client = null;
    expect(await fetchEngineClosedRanges("b", "2026-11-23", "2026-12-23")).toBeNull();
  });
});

describe("fetchEngineBranchHours", () => {
  function tables(weekly: unknown, branch: unknown) {
    from.mockImplementation((table: string) => {
      if (table === "branch_working_hours") return { select: () => ({ eq: () => Promise.resolve(weekly) }) };
      if (table === "branches") return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve(branch) }) }) };
      throw new Error(`unexpected table ${table}`);
    });
  }

  it("returns the weekly rows as stored plus the open/close fallback", async () => {
    const rows = [{ day_of_week: 0, start_time: "09:00:00", end_time: "17:00:00", is_day_off: false }];
    tables({ data: rows, error: null }, { data: { open_time: "08:00:00", close_time: "18:00:00" }, error: null });
    expect(await fetchEngineBranchHours("b")).toEqual({ weekly: rows, openTime: "08:00:00", closeTime: "18:00:00" });
  });

  it("a branch with no rows and no times comes back empty (the drawer then offers no slots)", async () => {
    tables({ data: [], error: null }, { data: null, error: null });
    expect(await fetchEngineBranchHours("b")).toEqual({ weekly: [], openTime: null, closeTime: null });
  });

  it("a read error on either table → null (unknown)", async () => {
    tables({ data: null, error: { message: "denied" } }, { data: { open_time: null, close_time: null }, error: null });
    expect(await fetchEngineBranchHours("b")).toBeNull();
    tables({ data: [], error: null }, { data: null, error: { message: "denied" } });
    expect(await fetchEngineBranchHours("b")).toBeNull();
  });
});

describe("a failed availability read is never 'no bookings' (ZMKT-55)", () => {
  /** from("rooms").select().eq().eq() resolving to `result`. */
  const roomsAnswer = (result: { data: unknown; error: unknown }) => {
    const q = { select: () => q, eq: () => q, then: (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad) };
    from.mockReturnValue(q);
  };
  const ROOMS = { data: [{ id: "r1", capacity: 2 }], error: null };
  const window = () => fetchEngineAvailabilityWindow("b", "2026-12-07", "2027-01-05");

  it("both reads ok: rooms and bookings", async () => {
    roomsAnswer(ROOMS);
    rpc.mockResolvedValue({ data: [{ id: "bk1" }], error: null });
    expect(await window()).toEqual({ rooms: [{ id: "r1", capacity: 2 }], bookings: [{ id: "bk1" }], noStaffStarts: new Set() });
  });

  it("a successful empty bookings answer is a real 'no bookings'", async () => {
    roomsAnswer(ROOMS);
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await window()).toEqual({ rooms: [{ id: "r1", capacity: 2 }], bookings: [], noStaffStarts: new Set() });
  });

  it.each([
    ["the bookings read errors (e.g. timed out)", () => rpc.mockResolvedValue({ data: null, error: { message: "fetch failed" } })],
    ["the bookings read has no data", () => rpc.mockResolvedValue({ data: null, error: null })],
  ])("%s → null", async (_n, arrange) => {
    roomsAnswer(ROOMS);
    arrange();
    expect(await window()).toBeNull();
  });

  it("the rooms read errors → null", async () => {
    roomsAnswer({ data: null, error: { message: "x" } });
    rpc.mockResolvedValue({ data: [], error: null });
    expect(await window()).toBeNull();
  });
});

describe("staff availability: service + duration (ZMKT-52, bookX's own rule)", () => {
  const roomsOk = () => {
    const q = { select: () => q, eq: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) };
    from.mockReturnValue(q);
  };
  const BASE = { p_branch_id: "b", p_start_date: "2026-12-08", p_end_date: "2027-01-06" };

  it.each([
    ["both set → both sent", { serviceId: "s1", durationMinutes: 45 }, { ...BASE, p_service_id: "s1", p_duration_minutes: 45 }],
    ["no options → neither (today's call)", undefined, BASE],
    ["no service → neither", { serviceId: null, durationMinutes: 45 }, BASE],
    ["no duration → neither", { serviceId: "s1", durationMinutes: 0 }, BASE],
  ])("%s", async (_n, opts, expected) => {
    roomsOk();
    rpc.mockResolvedValue({ data: [], error: null });
    await fetchEngineAvailabilityWindow("b", "2026-12-08", "2027-01-06", opts);
    expect(rpc).toHaveBeenLastCalledWith("public_check_branch_bookings_range", expected, { count: "exact" });
  });

  it("'no_staff' rows become date|HH:MM starts and never reach the bookings", async () => {
    roomsOk();
    const booking = { booking_date: "2026-12-08", start_time: "10:00:00", duration_minutes: 60, source: "booking" };
    const block = { booking_date: "2026-12-08", start_time: "12:00:00", duration_minutes: 30, source: "block" };
    rpc.mockResolvedValue({
      data: [
        booking,
        { booking_date: "2026-12-08", start_time: "18:30:00", duration_minutes: 15, source: "no_staff" },
        block,
        { booking_date: "2026-12-09", start_time: "09:15:00", duration_minutes: 15, source: "no_staff" },
      ],
      error: null,
    });
    const w = await fetchEngineAvailabilityWindow("b", "2026-12-08", "2027-01-06", { serviceId: "s1", durationMinutes: 45 });
    expect(w?.bookings).toEqual([booking, block]);
    expect([...(w?.noStaffStarts ?? [])].sort()).toEqual(["2026-12-08|18:30", "2026-12-09|09:15"]);
  });
});

describe("bookX cuts a reply at 1,000 rows without saying so (ZMKT-101)", () => {
  const CAP = 5;
  const day = (i: number) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
  /** n rows on each of `days` days from 2026-12-01 (row j of day i is "i-j"), already ordered. */
  const table = (perDay: number[]) => perDay.flatMap((n, i) => Array.from({ length: n }, (_, j) => ({ therapist_id: `${i}-${j}`, busy_date: day(i), start_time: "10:00:00", duration_minutes: 60 })));
  /** A fake bookX: answers any date range, but sends only the first CAP rows and the true total in `count`. */
  function fakeBookX(rows: ReturnType<typeof table>) {
    rpc.mockImplementation(async (_fn: string, args: { p_start_date: string; p_end_date: string }, opts?: { count?: string }) => {
      const hit = rows.filter((r) => r.busy_date >= args.p_start_date && r.busy_date <= args.p_end_date);
      return { data: hit.slice(0, CAP), error: null, count: opts?.count === "exact" ? hit.length : null };
    });
  }
  const read = (days: number) => fetchEngineTherapistWindow("o", "b", day(0), day(days - 1));

  it("joins the halves: the merged rows are the full set", async () => {
    const all = table([3, 4, 2, 5, 1, 3, 4, 2, 3, 1]); // 28 rows over 10 days, cap 5
    fakeBookX(all);
    const out = await read(10);
    expect(out).toHaveLength(all.length);
    expect(out?.map((r) => r.therapist_id).sort()).toEqual(all.map((r) => r.therapist_id).sort());
  });

  it("a 91-day window is read as 4 even chunks, all in flight at once, and the merged set is the full set", async () => {
    const all = table(Array.from({ length: 91 }, (_, i) => (i % 30 === 0 ? 1 : 0))); // 4 rows, none over the cap
    let live = 0;
    let peak = 0;
    rpc.mockImplementation(async (_fn: string, args: { p_start_date: string; p_end_date: string }) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      const hit = all.filter((r) => r.busy_date >= args.p_start_date && r.busy_date <= args.p_end_date);
      return { data: hit, error: null, count: hit.length };
    });
    const out = await read(91);
    expect(rpc).toHaveBeenCalledTimes(4);
    expect(peak).toBe(4);
    expect(rpc.mock.calls.map((c) => [c[1].p_start_date, c[1].p_end_date])).toEqual([
      [day(0), day(22)], [day(23), day(45)], [day(46), day(68)], [day(69), day(90)], // 23 / 23 / 23 / 22 days
    ]);
    expect(out?.map((r) => r.therapist_id).sort()).toEqual(all.map((r) => r.therapist_id).sort());
  });

  it("31 days is 2 calls (16 + 15 days)", async () => {
    fakeBookX(table([1]));
    await read(31);
    expect(rpc.mock.calls.map((c) => [c[1].p_start_date, c[1].p_end_date])).toEqual([[day(0), day(15)], [day(16), day(30)]]);
  });

  it("a chunk cut at the cap is halved and the halves joined; the other chunks are one call each", async () => {
    const all = table(Array.from({ length: 60 }, (_, i) => (i === 40 || i === 45 ? 3 : 0))); // chunk 2 has 6 > 5
    fakeBookX(all);
    const out = await read(60);
    expect(out).toHaveLength(6);
    expect(rpc.mock.calls.length).toBeGreaterThan(2);
    expect(rpc.mock.calls.filter((c) => c[1].p_start_date === day(0))).toHaveLength(1);
  });

  it("an error in any chunk → null", async () => {
    rpc.mockImplementation(async (_fn: string, args: { p_start_date: string }) =>
      args.p_start_date === day(23) ? { data: null, error: { message: "timed out" }, count: null } : { data: [], error: null, count: 0 });
    expect(await read(91)).toBeNull();
  });

  it("one day over the cap inside a later chunk → null", async () => {
    fakeBookX(table(Array.from({ length: 60 }, (_, i) => (i === 35 ? 7 : 0))));
    expect(await read(60)).toBeNull();
  });

  it("a window of exactly 30 days is one call", async () => {
    fakeBookX(table([1, 1, 1]));
    expect(await read(30)).toHaveLength(3);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("a range under the cap is one call", async () => {
    fakeBookX(table([1, 1, 1]));
    expect(await read(10)).toHaveLength(3);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("a range over the cap still gets the same answer as per-day reads", async () => {
    const all = table([2, 2, 2, 2, 2, 2]);
    fakeBookX(all);
    expect(await read(6)).toHaveLength(12);
  });

  it("one day over the cap → null, never a partial list", async () => {
    fakeBookX(table([2, 7, 2])); // day 1 alone has 7 > 5
    expect(await read(3)).toBeNull();
  });

  it("an error on any piece → null", async () => {
    fakeBookX(table([4, 4, 4, 4]));
    const real = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (fn: string, args: { p_start_date: string }, opts?: { count?: string }) =>
      args.p_start_date > day(0) ? { data: null, error: { message: "timed out" }, count: null } : real(fn, args, opts));
    expect(await read(4)).toBeNull();
  });

  it("the bookings read (with a service) is split the same way and keeps its no_staff starts", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ booking_date: day(i % 4), start_time: "10:00:00", duration_minutes: 30, source: i % 3 === 0 ? "no_staff" : "booking" }));
    rpc.mockImplementation(async (_fn: string, args: { p_start_date: string; p_end_date: string }) => {
      const hit = rows.filter((r) => r.booking_date >= args.p_start_date && r.booking_date <= args.p_end_date);
      return { data: hit.slice(0, CAP), error: null, count: hit.length };
    });
    const q = { select: () => q, eq: () => q, then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(ok) };
    from.mockReturnValue(q);
    const w = await fetchEngineAvailabilityWindow("b", day(0), day(3), { serviceId: "s1", durationMinutes: 45 });
    expect(w?.bookings).toHaveLength(rows.filter((r) => r.source === "booking").length);
    expect(w?.noStaffStarts.size).toBe(new Set(rows.filter((r) => r.source === "no_staff").map((r) => `${r.booking_date}|10:00`)).size);
  });
});
