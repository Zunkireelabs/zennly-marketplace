import { describe, expect, it } from "vitest";
import { isStaffProblemCode, isTimeGoneCode, nearestFreeTimes, nextFreeDay, isVisitSlotCode } from "./nearest-times";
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
    // ZMKT-61: a professional bookX can't find goes back to the professional step, like INVALID_THERAPIST.
    expect(isStaffProblemCode("THERAPIST_NOT_FOUND")).toBe(true);
    expect(isTimeGoneCode("THERAPIST_NOT_FOUND")).toBe(false);
    // The other new guard codes keep the plain message, no special recovery (TIME_GONE unchanged).
    for (const c of ["OFF_SHIFT", "OTHER_BRANCH", "OVERRIDE_NOT_ALLOWED"]) {
      expect(isTimeGoneCode(c)).toBe(false);
      expect(isStaffProblemCode(c)).toBe(false);
    }
    expect(isStaffProblemCode(undefined)).toBe(false);
  });
});

describe("ZMKT-87 which refusals of a visit offer other times (B6)", () => {
  it("slot and staff codes do", () => {
    for (const c of ["ANY_CAPACITY_FULL", "THERAPIST_CONFLICT", "ROOMS_FULL", "OVERLAP", "OFF_SHIFT", "THERAPIST_NOT_ONLINE"]) {
      expect(isVisitSlotCode(c)).toBe(true);
    }
  });

  it("settings, service and sign-in codes don't", () => {
    for (const c of ["MULTI_SERVICE_OFF", "TOO_MANY_SERVICES", "COMBO_NOT_ALONE", "INVALID_SERVICE", "UNAUTHENTICATED", "RETRY", undefined]) {
      expect(isVisitSlotCode(c)).toBe(false);
    }
  });
});
