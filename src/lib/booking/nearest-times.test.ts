import { describe, expect, it } from "vitest";
import { isStaffProblemCode, isTimeGoneCode, nearestFreeTimes, nextFreeDay } from "./nearest-times";
import type { SoloDay } from "./engine-availability";

const slot = (time24: string, isAvailable: boolean, isPast = false) => ({ time24, time12: time24, maleAvailable: true, femaleAvailable: true, isPast, isAvailable });
const day = (date: string, times: [string, boolean][], isClosed = false): SoloDay => ({ date, slots: times.map(([t, a]) => slot(t, a)), isClosed, closedReason: isClosed ? "day-off" : null });

const days: SoloDay[] = [
  day("2026-11-23", [["10:00", false], ["10:30", true], ["11:00", true], ["15:00", true]]),
  day("2026-11-24", [["09:00", true], ["10:00", true]]),
  day("2026-11-25", [], true),
];

describe("nearestFreeTimes", () => {
  it("gives the three closest free times, earliest first, leaving the wanted one out", () => {
    const got = nearestFreeTimes(days, { date: "2026-11-23", time24: "10:00" });
    expect(got.map((g) => `${g.date} ${g.time24}`)).toEqual(["2026-11-23 10:30", "2026-11-23 11:00", "2026-11-23 15:00"]);
  });
  it("reaches into the next day when the day itself is nearly full, and skips closed days and past slots", () => {
    const d: SoloDay[] = [{ ...day("2026-11-23", [["10:00", true]]), slots: [slot("10:00", true, true)] }, day("2026-11-24", [["09:00", true]]), day("2026-11-25", [["10:00", true]], true)];
    expect(nearestFreeTimes(d, { date: "2026-11-23", time24: "10:00" }).map((g) => g.date)).toEqual(["2026-11-24"]);
  });
  it("says nothing when nothing is free", () => {
    expect(nearestFreeTimes([day("2026-11-23", [["10:00", false]])], { date: "2026-11-23", time24: "10:00" })).toEqual([]);
  });
});

describe("nextFreeDay", () => {
  it("is the first later day with a free time", () => {
    expect(nextFreeDay(days, "2026-11-23")).toBe("2026-11-24");
    expect(nextFreeDay(days, "2026-11-24")).toBeNull(); // the 25th is closed
  });
});

describe("which refusals get which recovery", () => {
  it("time gone vs a professional problem", () => {
    for (const c of ["THERAPIST_CONFLICT", "ROOM_FULL", "ROOMS_FULL", "BRANCH_ONLINE_CAPACITY"]) expect(isTimeGoneCode(c)).toBe(true);
    for (const c of ["THERAPIST_NOT_ELIGIBLE", "THERAPIST_INACTIVE", "THERAPIST_ABSENT", "THERAPIST_CHECKED_OUT", "INVALID_THERAPIST", "THERAPIST_NOT_ONLINE"]) expect(isStaffProblemCode(c)).toBe(true);
    expect(isTimeGoneCode("CLOSED_DATE")).toBe(false);
    expect(isStaffProblemCode(undefined)).toBe(false);
  });
});
