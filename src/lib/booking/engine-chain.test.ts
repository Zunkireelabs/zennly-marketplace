import { describe, expect, it } from "vitest";
import { computeSoloSlots, findSmartTip, minutesToTime24, timeToMinutes, type Segment } from "./engine-availability";

const DATE = "2026-12-15";
type Params = Parameters<typeof computeSoloSlots>[0];
type Busy = NonNullable<Params["therapistWindowRows"]>[number];
type Booking = Params["bookings"][number];

const busy = (therapist_id: string | null, start_time: string, duration_minutes = 30): Busy => ({ therapist_id, busy_date: DATE, start_time, duration_minutes });
const booking = (start_time: string, over: Partial<Booking> = {}): Booking => ({
  booking_date: DATE,
  start_time,
  duration_minutes: 30,
  room_id: null,
  therapist_gender: null,
  gender_preference: null,
  counts_as_online_capacity: false,
  ...over,
});
const base = (over: Partial<Params> = {}): Params => ({
  dates: [DATE],
  rooms: [{ id: "r1", capacity: 1 }],
  bookings: [],
  therapistWindowRows: [],
  therapistWindowError: false,
  therapistFilter: null,
  durationMinutes: 60,
  genderPreference: "no-preference",
  enableRooms: true,
  therapistCounts: { male: 0, female: 0 },
  closedRanges: [],
  hours: { weekly: [], openTime: "10:00", closeTime: "13:00" },
  onlineCapacity: null,
  now: new Date("2026-12-14T00:00:00Z"),
  ...over,
});
const seg = (durationMinutes: number, therapistId: string | null, eligibleIds: string[] = ["a", "b"], over: Partial<Segment> = {}): Segment => ({
  durationMinutes,
  therapistId,
  eligibleIds,
  ...over,
});
const free = (params: Params, segments: Segment[]) =>
  computeSoloSlots({ ...params, segments })[0].slots.filter((s) => s.isAvailable).map((s) => s.time24);

describe("several services back to back (A14-A17)", () => {
  const two = [seg(60, "a"), seg(30, "b")];

  it("offers only starts where all fit before closing, in pick order", () => {
    expect(free(base(), two)).toEqual(["10:00", "10:30", "11:00", "11:30"]);
  });

  it("each named person only has to be free for their own span (staff busy mid-chain)", () => {
    // b is needed an hour after the start, a only for the first hour.
    expect(free(base({ therapistWindowRows: [busy("b", "11:00")] }), two)).toEqual(["10:30", "11:00", "11:30"]);
    expect(free(base({ therapistWindowRows: [busy("a", "12:30")] }), two)).toEqual(["10:00", "10:30", "11:00", "11:30"]);
  });

  it("closed days, past starts and an unread staff window offer nothing", () => {
    expect(free(base({ closedRanges: [{ startDate: DATE, endDate: DATE }] }), two)).toEqual([]);
    expect(free(base({ therapistWindowError: true, therapistWindowRows: null }), two)).toEqual([]);
    expect(free(base({ now: new Date("2026-12-15T05:20:00Z") }), two)).toEqual(["11:30"]); // 11:05 in Kathmandu
  });

  it("needs a free room for the 2nd service too", () => {
    expect(free(base({ bookings: [booking("11:00", { room_id: "r1" })] }), two)).toEqual(["11:30"]);
  });

  it("a :45 row is checked against every half-hour it touches (A17)", () => {
    const s = [seg(45, null), seg(30, "b")]; // from 10:00 the second row is 10:45-11:15
    expect(free(base({ therapistWindowRows: [busy("b", "11:00")] }), s)).not.toContain("10:00");
    expect(free(base({ bookings: [booking("10:30", { room_id: "r1" })] }), s)).not.toContain("10:00");
    const limited = base({ onlineCapacity: 1, bookings: [booking("11:00", { counts_as_online_capacity: true })] });
    expect(free(limited, [seg(45, "a"), seg(30, null)])).not.toContain("10:00");
    const staffOff = [seg(45, null), seg(30, null, ["a", "b"], { genderCounts: { male: 0, female: 1 } })];
    expect(free(base({ bookings: [booking("11:00", { therapist_gender: "female" })] }), staffOff)).not.toContain("10:00");
  });

  it("an Any row needs more free eligible staff than unassigned bookings (A15)", () => {
    const params = base({ therapistWindowRows: [busy(null, "11:00"), busy("a", "11:00")] });
    expect(free(params, [seg(60, "a"), seg(30, null)])).not.toContain("10:00");
    expect(free(base({ therapistWindowRows: [busy(null, "11:00")] }), [seg(60, "a"), seg(30, null)])).toContain("10:00");
  });

  it("someone not eligible for an Any row's service doesn't count", () => {
    const params = base({ therapistWindowRows: [busy("a", "11:00")] });
    expect(free(params, [seg(60, "b"), seg(30, null, ["a"])])).not.toContain("10:00");
    expect(free(params, [seg(60, "b"), seg(30, null, ["a", "b"])])).toContain("10:00");
    expect(free(params, [seg(60, "b"), seg(30, null, [])])).toEqual([]);
  });

  it("the online limit and no_staff starts hold Any rows only (A16)", () => {
    const params = base({ onlineCapacity: 1, bookings: [booking("11:00", { counts_as_online_capacity: true })] });
    expect(free(params, two)).toContain("10:00");
    expect(free(params, [seg(60, "a"), seg(30, null)])).not.toContain("10:00");
    const noStaffStarts = new Set([`${DATE}|11:00`]);
    expect(free(base(), [seg(60, "a"), seg(30, null, ["b"], { noStaffStarts })])).not.toContain("10:00");
    expect(free(base(), [seg(60, "a"), seg(30, "b", ["b"], { noStaffStarts })])).toContain("10:00");
  });

  it("gender headcount only where a segment carries it (staff choice off)", () => {
    const params = base({ bookings: [booking("11:00", { therapist_gender: "female" })] });
    const counted = { genderCounts: { male: 0, female: 1 } };
    expect(free(params, [seg(60, null), seg(30, null)])).toContain("10:00");
    expect(free(params, [seg(60, null), seg(30, null, ["a", "b"], counted)])).not.toContain("10:00");
  });
});

describe("Smart tip (A24)", () => {
  // Rina (a) is busy 12:00-12:30, so both rows fit with her only from 12:30.
  const rina = base({
    hours: { weekly: [], openTime: "11:00", closeTime: "14:00" },
    therapistWindowRows: [busy("a", "12:00", 30)],
  });
  const rows = [seg(60, "a"), seg(30, "a")];

  it("earlier than the first full fit: keep who can stay, the studio picks the rest", () => {
    expect(free(rina, rows)[0]).toBe("12:30");
    expect(findSmartTip(rina, DATE, rows)).toMatchObject({ time24: "11:00", therapistIds: ["a", null], switched: [1] });
  });

  it("shows when nothing fits the day", () => {
    const none = base({ therapistWindowRows: [busy("a", "11:00", 120)] });
    expect(free(none, rows)).toEqual([]);
    expect(findSmartTip(none, DATE, rows)).toMatchObject({ time24: "10:00", therapistIds: ["a", null] });
  });

  it("no card with one service, every row Any, no earlier candidate, or a closed day", () => {
    expect(findSmartTip(rina, DATE, [seg(60, "a")])).toBeNull();
    expect(findSmartTip(rina, DATE, [seg(60, null), seg(30, null)])).toBeNull();
    expect(findSmartTip(base(), DATE, rows)).toBeNull();
    expect(findSmartTip({ ...rina, closedRanges: [{ startDate: DATE, endDate: DATE }] }, DATE, rows)).toBeNull();
  });

  it("the Any rows of the tip pass A15", () => {
    // Only b could take the second row at 12:00, and one unassigned booking already needs them.
    const taken = { ...rina, therapistWindowRows: [...rina.therapistWindowRows!, busy(null, "12:00", 30)] };
    expect(findSmartTip(taken, DATE, rows)).toBeNull();
  });

  it("matches brute force over every way of switching named rows (A15 included)", () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const ids = ["a", "b", "c"];
    let tips = 0;
    for (let run = 0; run < 3000; run++) {
      const busyRows = Array.from({ length: rand(9) }, () => busy([null, ...ids][rand(4)], minutesToTime24(600 + rand(16) * 15), [15, 30, 60][rand(3)]));
      const bookings = Array.from({ length: rand(3) }, () =>
        booking(minutesToTime24(600 + rand(8) * 30), { room_id: rand(2) ? "r1" : null, counts_as_online_capacity: true })
      );
      const params = base({ therapistWindowRows: busyRows, bookings, onlineCapacity: rand(2) ? 1 : null, hours: { weekly: [], openTime: "10:00", closeTime: "14:00" } });
      const segments = Array.from({ length: 2 + rand(2) }, () => seg([15, 30, 45, 60][rand(4)], rand(3) ? ids[rand(3)] : null, ids));

      const named = segments.flatMap((s, i) => (s.therapistId ? [i] : []));
      const variant = (mask: number) => segments.map((s, i) => (mask & (1 << named.indexOf(i)) && s.therapistId ? { ...s, therapistId: null } : s));
      const first = free(params, segments)[0];
      let want: number | null = null;
      // Every mask that switches at least one named row and leaves at least one named.
      for (let mask = 1; mask < (1 << named.length) - 1; mask++) {
        const t = free(params, variant(mask))[0];
        if (t && (!first || t < first) && (want === null || timeToMinutes(t) < want)) want = timeToMinutes(t);
      }
      const tip = findSmartTip(params, DATE, segments);
      expect(tip ? timeToMinutes(tip.time24) : null).toBe(want);
      if (tip) tips++;
    }
    expect(tips).toBeGreaterThan(50);
  });
});

// ZMKT-87 (B12): bookX's B2 (bookx-6e's final wording), for one row's span [start, end):
//   free = eligible (public_get_bookable_therapists, p_for_group_booking true) minus everyone with any
//          public_check_therapist_bookings_range row in the span whose source isn't 'unassigned';
//   unassigned = that read's therapist_id-null rows in the span;
//   Any is allowed only if free > unassigned. Earlier rows of the same visit end before a later one starts.
// Known difference, on purpose: we floor to the half-hour grid and bookX compares exact [start, end), so we can
// hide a time it would accept, never offer one it refuses.
describe("Any rows against bookX's B2 (ZMKT-87)", () => {
  const visit = [seg(60, null), seg(30, null)];
  const at11 = (rows: Busy[]) => free(base({ therapistWindowRows: rows }), visit).includes("11:00");
  /** A row as bookX sends it: a person's own (booking, block, absence…), or an unassigned booking. */
  const from = (source: string, therapist_id: string | null, start: string, minutes = 30): Busy => {
    const row = { ...busy(therapist_id, start, minutes), source };
    return row;
  };

  it("a person with any row of theirs in the span is not free, whatever its source", () => {
    for (const source of ["booking", "block", "absence", "shift"]) {
      expect(at11([from(source, "a", "11:00")])).toBe(true);
      expect(at11([from(source, "a", "11:00"), from(source, "b", "11:00")])).toBe(false);
    }
  });

  it("free must be MORE than unassigned: equal is refused", () => {
    expect(at11([from("unassigned", null, "11:00")])).toBe(true);
    expect(at11([from("unassigned", null, "11:00"), from("unassigned", null, "11:00")])).toBe(false);
    expect(at11([from("booking", "a", "11:00"), from("unassigned", null, "11:00")])).toBe(false);
  });

  it("only eligible people count", () => {
    expect(at11([from("booking", "a", "11:00"), from("booking", "zz", "11:00")])).toBe(true);
  });

  it("the span is [start, end): what ends at the start, or starts at the end, doesn't count", () => {
    const around = (start: string) => [from("booking", "a", start), from("booking", "b", start)];
    expect(at11(around("10:30"))).toBe(true);
    expect(at11(around("12:30"))).toBe(true);
    expect(at11(around("12:00"))).toBe(false);
  });

  it("each row counts the unassigned bookings over its own span", () => {
    expect(at11([from("unassigned", null, "12:00"), from("unassigned", null, "12:00")])).toBe(false);
    expect(at11([from("unassigned", null, "11:00"), from("unassigned", null, "12:00")])).toBe(true);
  });

  it("an earlier Any row of the same visit ends before the next begins, so one person can take both", () => {
    expect(free(base(), [seg(60, null, ["a"]), seg(30, null, ["a"])])).toContain("11:00");
  });
});
