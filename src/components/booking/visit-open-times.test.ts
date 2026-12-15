import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SoloDay } from "@/lib/booking/engine-availability";

const rpc = vi.fn();
vi.mock("@/lib/booking/engine-client", () => ({ getEngineClient: () => ({ rpc }) }));

const slot = (time24: string, isAvailable = true) => ({ time24, time12: time24, maleAvailable: true, femaleAvailable: true, isPast: false, isAvailable });
const day = (date: string, ...slots: ReturnType<typeof slot>[]): SoloDay => ({ date, slots, isClosed: false, closedReason: null });
const anyRows = [{ serviceId: "mani", personId: null }, { serviceId: "pedi", personId: "rina" }];

// A fresh module each time: the "log once" flag is module state.
const load = async () => ({
  ...(await import("./visit-times")),
  ...(await import("@/lib/booking/engine-data")),
  ...(await import("@/lib/booking/engine-availability")),
  ...(await import("@/lib/booking/nearest-times")),
});
beforeEach(() => {
  vi.resetModules();
  rpc.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Open Any times (ZMKT-87 B14)", () => {
  it("AC1: a start shows only if our engine allows it and bookX lists it; other days are untouched", async () => {
    const { onlyOpen } = await load();
    const days = [day("2099-01-01", slot("10:00"), slot("10:30"), slot("11:00", false)), day("2099-01-02", slot("10:00"))];
    const out = onlyOpen(days, "2099-01-01", ["10:30", "11:00"]);
    expect(out[0].slots.map((s) => s.isAvailable)).toEqual([false, true, false]);
    expect(out[1]).toBe(days[1]);
  });

  it("AC1: sends the visit's rows in order with one gender preference and the step", async () => {
    const { fetchEngineOpenAnyTimes } = await load();
    rpc.mockResolvedValue({ data: { success: true, times: ["10:30"] }, error: null });
    const rows = [{ serviceId: "mani", therapistId: null }, { serviceId: "pedi", therapistId: "rina" }];
    expect(await fetchEngineOpenAnyTimes("x-org", "b1", "2099-01-01", rows, 30)).toEqual(["10:30"]);
    expect(rpc).toHaveBeenCalledWith("public_get_open_any_times", {
      p_org_slug: "x-org",
      p_branch_id: "b1",
      p_date: "2099-01-01",
      p_rows: [
        { service_id: "mani", therapist_id: null, gender_preference: null },
        { service_id: "pedi", therapist_id: "rina", gender_preference: null },
      ],
      p_step_min: 30,
    });
  });

  it("AC2: nothing to ask with every row named, or no start of ours that day", async () => {
    const { openTimesKey } = await load();
    const open = day("2099-01-01", slot("10:00"));
    expect(openTimesKey("x", "b1", open, [{ serviceId: "mani", personId: "rina" }], 0)).toBeNull();
    expect(openTimesKey("x", "b1", day("2099-01-01", slot("10:00", false)), anyRows, 0)).toBeNull();
    expect(openTimesKey("x", "b1", undefined, anyRows, 0)).toBeNull();
    expect(openTimesKey("x", "b1", open, anyRows, 0)).not.toBeNull();
  });

  it("asks on the 15-minute grid only when our own starts are on :15 or :45", async () => {
    const { openTimesKey } = await load();
    expect(JSON.parse(openTimesKey("x", "b1", day("2099-01-01", slot("10:00"), slot("10:30")), anyRows, 0)!)[4]).toBe(30);
    expect(JSON.parse(openTimesKey("x", "b1", day("2099-01-01", slot("09:15"), slot("09:45")), anyRows, 0)!)[4]).toBe(15);
  });

  it("AC3: an error, a missing function, a refusal or an odd reply reads as null, logged once", async () => {
    const { fetchEngineOpenAnyTimes } = await load();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const ask = () => fetchEngineOpenAnyTimes("x", "b1", "2099-01-01", [{ serviceId: "mani", therapistId: null }], 30);
    for (const reply of [
      { data: null, error: { code: "PGRST202", message: "Could not find the function" } },
      { data: { success: false, error_code: "INVALID_STEP" }, error: null },
      { data: { success: true }, error: null },
      { data: { success: true, times: ["10:00", 1030] }, error: null },
      { data: { success: true, times: ["10:00:00"] }, error: null },
      { data: null, error: null },
    ]) {
      rpc.mockResolvedValueOnce(reply);
      expect(await ask()).toBeNull();
    }
    rpc.mockRejectedValueOnce(new Error("offline"));
    expect(await ask()).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("AC3: a reply that never comes is given up on", async () => {
    const { fetchEngineOpenAnyTimes } = await load();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.useFakeTimers();
    rpc.mockReturnValue(new Promise(() => {}));
    const got = fetchEngineOpenAnyTimes("x", "b1", "2099-01-01", [{ serviceId: "mani", therapistId: null }], 30);
    await vi.advanceTimersByTimeAsync(4000);
    expect(await got).toBeNull();
  });

  it("an empty list from bookX is an answer: that day has no start", async () => {
    const { fetchEngineOpenAnyTimes } = await load();
    rpc.mockResolvedValue({ data: { success: true, times: [] }, error: null });
    expect(await fetchEngineOpenAnyTimes("x", "b1", "2099-01-01", [{ serviceId: "mani", therapistId: null }], 30)).toEqual([]);
  });

  it("AC4: a new date, new rows or a refresh is a new question, so an older answer no longer matches", async () => {
    const { openTimesKey } = await load();
    const ask = (date: string, rows = anyRows, tick = 0) => openTimesKey("x", "b1", day(date, slot("10:00")), rows, tick);
    const first = ask("2099-01-01");
    expect(ask("2099-01-01")).toBe(first);
    expect(ask("2099-01-02")).not.toBe(first);
    expect(ask("2099-01-01", [anyRows[1], anyRows[0]])).not.toBe(first);
    expect(ask("2099-01-01", anyRows, 1)).not.toBe(first);
  });

  it("AC7: after a refusal the nearest times are all on bookX's list; a failed read keeps today's", async () => {
    const { fetchEngineOpenAnyTimes, nearestFreeTimes, refusalDays } = await load();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const days = [day("2099-01-01", slot("09:30"), slot("10:00"), slot("10:30"), slot("11:00")), day("2099-01-02", slot("10:00"))];
    const want = { date: "2099-01-01", time24: "10:00" };
    const ask = () => fetchEngineOpenAnyTimes("x", "b1", want.date, [{ serviceId: "mani", therapistId: null }], 30);
    const offer = (open: readonly string[] | null | undefined) => nearestFreeTimes(refusalDays(days, want.date, open), want).map((t) => `${t.date} ${t.time24}`);

    rpc.mockResolvedValueOnce({ data: { success: true, times: ["10:00", "11:00"] }, error: null });
    expect(offer(await ask())).toEqual(["2099-01-01 11:00"]);
    rpc.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
    expect(offer(await ask())).toEqual(nearestFreeTimes(days, want).map((t) => `${t.date} ${t.time24}`));
    expect(offer([])).toEqual([]);
    expect(offer(undefined)).toEqual([]);
  });

  it("AC8: the Smart tip never offers a start bookX doesn't list", async () => {
    const { findSmartTip } = await load();
    // Rina is taken 09:00-11:00 and from 11:30; Maya is free. Named Rina then Asha: our engine's tip is 09:00.
    const input = {
      rooms: [],
      bookings: [],
      therapistWindowRows: [
        { therapist_id: "rina", busy_date: "2099-01-01", start_time: "09:00:00", duration_minutes: 120 },
        { therapist_id: "rina", busy_date: "2099-01-01", start_time: "11:30:00", duration_minutes: 60 },
      ],
      therapistWindowError: false,
      therapistFilter: null,
      durationMinutes: 0,
      genderPreference: "no-preference" as const,
      enableRooms: false,
      therapistCounts: { male: 0, female: 0 },
      closedRanges: [],
      hours: { openTime: "09:00", closeTime: "13:00", weekly: [] },
      onlineCapacity: null,
    };
    const segment = (therapistId: string) => ({ durationMinutes: 30, therapistId, eligibleIds: ["rina", "asha", "maya"] });
    const tip = (open?: string[] | null) => findSmartTip(input, "2099-01-01", [segment("rina"), segment("asha")], open)?.time24 ?? null;

    expect(tip()).toBe("09:00");
    expect(tip(null)).toBe("09:00");
    expect(tip(["09:30", "11:30"])).toBe("09:30");
    expect(tip([])).toBeNull();
    // 11:00 is where the current choices fit for us, so a later start is no tip...
    expect(tip(["11:00", "11:30"])).toBeNull();
    // ...unless bookX doesn't list 11:00: then it is no fit, and 11:30 (Rina switched) can be offered.
    expect(tip(["11:30"])).toBe("11:30");
  });

  it("asks about a day with no start of ours when it has a Smart tip, never when every row is named", async () => {
    const { openTimesKey } = await load();
    const none = day("2099-01-01", slot("10:00", false));
    expect(openTimesKey("x", "b1", none, anyRows, 0, true)).not.toBeNull();
    expect(openTimesKey("x", "b1", none, [{ serviceId: "mani", personId: "rina" }], 0, true)).toBeNull();
  });

  it("AC9-AC11: two named rows, and the tip stands only if bookX lists its start for the tip's rows", async () => {
    const { fetchEngineOpenAnyTimes, findSmartTip, openTimesKey, tipRows, tipStands } = await load();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const input = {
      rooms: [],
      bookings: [],
      therapistWindowRows: [{ therapist_id: "rina", busy_date: "2099-01-01", start_time: "09:00:00", duration_minutes: 120 }],
      therapistWindowError: false,
      therapistFilter: null,
      durationMinutes: 0,
      genderPreference: "no-preference" as const,
      enableRooms: false,
      therapistCounts: { male: 0, female: 0 },
      closedRanges: [],
      hours: { openTime: "09:00", closeTime: "13:00", weekly: [] },
      onlineCapacity: null,
    };
    const segment = (therapistId: string) => ({ durationMinutes: 30, therapistId, eligibleIds: ["rina", "asha", "maya"] });
    const tip = findSmartTip(input, "2099-01-01", [segment("rina"), segment("asha")])!;
    const current = [{ serviceId: "mani", personId: "rina" }, { serviceId: "pedi", personId: "asha" }];
    const open = day("2099-01-01", slot("09:00", false), slot("11:00"));

    // Nothing to ask for the rows as they are; the tip's own rows have an "Any".
    expect(openTimesKey("x", "b1", open, current, 0, true)).toBeNull();
    expect(tipRows(current, tip)).toEqual([{ serviceId: "mani", personId: null }, { serviceId: "pedi", personId: "asha" }]);
    expect(openTimesKey("x", "b1", open, tipRows(current, tip), 0, true)).not.toBeNull();

    const ask = () => fetchEngineOpenAnyTimes("x", "b1", "2099-01-01", [{ serviceId: "mani", therapistId: null }, { serviceId: "pedi", therapistId: "asha" }], 30);
    rpc.mockResolvedValueOnce({ data: { success: true, times: ["09:30", "11:00"] }, error: null });
    expect(tipStands(tip, await ask())).toBe(false);
    rpc.mockResolvedValueOnce({ data: { success: true, times: ["09:00"] }, error: null });
    expect(tipStands(tip, await ask())).toBe(true);
    rpc.mockResolvedValueOnce({ data: null, error: { message: "offline" } });
    expect(tipStands(tip, await ask())).toBe(true);
  });
});
