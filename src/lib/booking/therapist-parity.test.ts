import { describe, expect, it } from "vitest";
import { anyProfessionalFree, buildTherapistOccupancy, computeSoloSlots, isTherapistFree, type BranchHours } from "./engine-availability";

/**
 * Parity with bookX: the same nine cases as bookX's
 * src/pages/provider-profile-flow/utils/therapistAvailability.test.js (isTherapistFree / anyProfessionalFree),
 * run through the ported helpers AND through computeSoloSlots, so the marketplace and bookX give one answer
 * about who is free when. 30-minute grid, a start is aligned DOWN, a span is every slot from floor(start)
 * while it is before the end.
 */

const D = "2026-10-10"; // a Saturday
const T1 = "t1";
const T2 = "t2";
const row = (therapist_id: string | null, start_time: string, duration_minutes: number) => ({ therapist_id, busy_date: D, start_time, duration_minutes });

describe("isTherapistFree / anyProfessionalFree (bookX cases)", () => {
  it("a) a booked therapist is busy only for their own span", () => {
    const occ = buildTherapistOccupancy([row(T1, "10:00", 60)]);
    expect(isTherapistFree(occ, T1, D, 630, 60)).toBe(false);
    expect(isTherapistFree(occ, T2, D, 630, 60)).toBe(true);
    expect(isTherapistFree(occ, T1, D, 660, 30)).toBe(true);
  });
  it("b) an off-grid start is aligned down", () => {
    const occ = buildTherapistOccupancy([row(T1, "16:05", 20)]);
    expect(isTherapistFree(occ, T1, D, 960, 30)).toBe(false);
    expect(isTherapistFree(occ, T1, D, 990, 30)).toBe(true);
  });
  it("c) an all-day absence blocks every slot", () => {
    const occ = buildTherapistOccupancy([row(T1, "00:00", 1440)]);
    expect(isTherapistFree(occ, T1, D, 540, 60)).toBe(false);
    expect(isTherapistFree(occ, T1, D, 1170, 30)).toBe(false);
  });
  it("d) a checkout blocks from that time to the end of the day", () => {
    const occ = buildTherapistOccupancy([row(T1, "15:00", 540)]);
    expect(isTherapistFree(occ, T1, D, 840, 30)).toBe(true);
    expect(isTherapistFree(occ, T1, D, 900, 30)).toBe(false);
    expect(isTherapistFree(occ, T1, D, 1200, 30)).toBe(false);
  });
  it("e) an unassigned booking is not any one therapist's", () => {
    const occ = buildTherapistOccupancy([row(null, "10:00", 60)]);
    expect(occ.unassigned[D].get(600)).toBe(1);
    expect(isTherapistFree(occ, T1, D, 600, 60)).toBe(true);
  });
  it("f) one free eligible therapist is taken by the unassigned booking", () => {
    const occ = buildTherapistOccupancy([row(T1, "10:00", 60), row(null, "10:00", 60)]);
    expect(anyProfessionalFree(occ, [T1, T2], D, 600, 60)).toBe(false); // 1 free > 1 unassigned is false
  });
  it("g) an unassigned booking alone leaves one of two free", () => {
    const occ = buildTherapistOccupancy([row(null, "10:00", 60)]);
    expect(anyProfessionalFree(occ, [T1, T2], D, 600, 60)).toBe(true);
  });
  it("h) nobody eligible is never free", () => {
    expect(anyProfessionalFree(buildTherapistOccupancy([]), [], D, 600, 60)).toBe(false);
  });
  it("i) every slot of the span needs someone: both busy in the third slot", () => {
    const occ = buildTherapistOccupancy([row(T1, "10:30", 30), row(T2, "10:30", 30)]);
    expect(anyProfessionalFree(occ, [T1, T2], D, 600, 90)).toBe(false);
  });
});

describe("the same cases through computeSoloSlots", () => {
  const hours: BranchHours = {
    weekly: Array.from({ length: 7 }, (_, i) => ({ day_of_week: i, start_time: "09:00:00", end_time: "17:00:00", is_day_off: false })),
    openTime: null,
    closeTime: null,
  };
  const free = (rows: ReturnType<typeof row>[], therapistId: string | null, duration = 60, eligibleIds = [T1, T2], error = false) => {
    const [day] = computeSoloSlots({
      dates: [D],
      rooms: [],
      bookings: [],
      therapistWindowRows: rows,
      therapistWindowError: error,
      therapistFilter: { therapistId, eligibleIds },
      durationMinutes: duration,
      genderPreference: "no-preference",
      enableRooms: false,
      therapistCounts: { male: 0, female: 0 },
      closedRanges: [],
      hours,
      onlineCapacity: null,
      now: new Date("2026-01-01T00:00:00Z"),
    });
    return new Set(day.slots.filter((s) => s.isAvailable).map((s) => s.time24.slice(0, 5)));
  };

  it("a named professional is blocked only for their own span", () => {
    const rows = [row(T1, "10:00", 60)];
    const t1 = free(rows, T1);
    expect(t1.has("10:00") || t1.has("10:30") || t1.has("09:30")).toBe(false); // 09:30 + 60 min runs into 10:00
    expect(t1.has("11:00")).toBe(true);
    expect(t1.has("09:00")).toBe(true);
    const t2 = free(rows, T2);
    expect(t2.has("10:00") && t2.has("10:30")).toBe(true);
  });
  it("any professional: one free therapist is taken by an unassigned booking (f), left free without it (g)", () => {
    expect(free([row(T1, "10:00", 60), row(null, "10:00", 60)], null).has("10:00")).toBe(false);
    expect(free([row(null, "10:00", 60)], null).has("10:00")).toBe(true);
  });
  it("any professional: both busy in one slot of the span blocks the start (i)", () => {
    const rows = [row(T1, "10:30", 30), row(T2, "10:30", 30)];
    expect(free(rows, null, 90).has("10:00")).toBe(false);
    expect(free(rows, null, 30).has("10:00")).toBe(true);
  });
  it("an all-day absence leaves the named professional no time at all (c)", () => {
    expect(free([row(T1, "00:00", 1440)], T1).size).toBe(0);
  });
  it("nobody eligible offers nothing (h); a failed busy read offers nothing, never everything", () => {
    expect(free([], null, 60, []).size).toBe(0);
    expect(free([], T1, 60, [T1], true).size).toBe(0);
  });
});
