import { afterEach, describe, expect, it, vi } from "vitest";
import { createCanceller, kathmanduNow, reasonLine, selfServiceOf, splitAppointments, type Visit } from "./appointments";
import type { LookupRow } from "./studio-lookup";

const row = (no: string, date: string, start: string, end: string, extra: LookupRow = {}): LookupRow => ({
  booking_number: no,
  date,
  start_time: start,
  end_time: end,
  status: "Confirmed",
  ...extra,
});
const split = (bookings: LookupRow[], now: string) => splitAppointments([{ slug: "sami", bookings }], new Date(now));
const numbers = (visits: Visit[]) => visits.map((v) => v.rows.map((r) => r.booking_number));

describe("splitAppointments", () => {
  it("reads now on Kathmandu's clock", () => {
    // 18:15 UTC is midnight in Kathmandu.
    expect(kathmanduNow(new Date("2026-12-16T18:14:59Z"))).toBe("2026-12-16 23:59:59");
    expect(kathmanduNow(new Date("2026-12-16T18:15:00Z"))).toBe("2026-12-17 00:00:00");
  });

  it("moves a booking to Past when it ends in Kathmandu, whatever the UTC date is", () => {
    const rows = [row("late", "2026-12-16", "23:00:00", "23:45:00"), row("early", "2026-12-17", "00:30:00", "01:00:00")];
    expect(numbers(split(rows, "2026-12-16T17:59:00Z").upcoming)).toEqual([["late"], ["early"]]); // 23:44
    expect(numbers(split(rows, "2026-12-16T18:00:00Z").upcoming)).toEqual([["early"]]); // 23:45, just ended
    expect(numbers(split(rows, "2026-12-16T18:00:00Z").past)).toEqual([["late"]]);
    // 01:00 on the 17th in Kathmandu, still the 16th in UTC.
    expect(split(rows, "2026-12-16T19:15:00Z").upcoming).toEqual([]);
  });

  it("sorts Upcoming soonest first and Past newest first, across studios", () => {
    const { upcoming, past } = splitAppointments(
      [
        { slug: "a", bookings: [row("a-far", "2027-03-01", "10:00:00", "11:00:00"), row("a-old", "2026-01-01", "10:00:00", "11:00:00")] },
        { slug: "b", bookings: [row("b-soon", "2027-01-01", "10:00:00", "11:00:00"), row("b-recent", "2026-11-01", "10:00:00", "11:00:00")] },
      ],
      new Date("2026-12-16T06:00:00Z")
    );
    expect(numbers(upcoming)).toEqual([["b-soon"], ["a-far"]]);
    expect(numbers(past)).toEqual([["b-recent"], ["a-old"]]);
  });

  it("puts cancelled, completed and no-show under Past, even with a future date", () => {
    const rows = ["Cancelled", "canceled", "Completed", "No Show", "no_show"].map((status, i) => row(`${i}`, "2027-01-01", "10:00:00", "11:00:00", { status }));
    const { upcoming, past } = split(rows, "2026-12-16T06:00:00Z");
    expect(upcoming).toEqual([]);
    expect(past).toHaveLength(5);
  });

  it("keeps a booking with no date yet under Upcoming", () => {
    expect(split([{ booking_number: "x", status: "pending" }], "2026-12-16T06:00:00Z").upcoming).toHaveLength(1);
  });

  it("makes one visit of rows sharing a visit_id, services in time order", () => {
    const rows = [row("2", "2027-01-01", "11:00:00", "12:00:00", { visit_id: "v" }), row("1", "2027-01-01", "10:00:00", "11:00:00", { visit_id: "v" }), row("3", "2027-01-01", "12:00:00", "13:00:00")];
    expect(numbers(split(rows, "2026-12-16T06:00:00Z").upcoming)).toEqual([["1", "2"], ["3"]]);
  });

  it("keeps a visit that straddles midnight as one card, upcoming until its last service ends", () => {
    const rows = [row("1", "2026-12-16", "23:00:00", "23:50:00", { visit_id: "v" }), row("2", "2026-12-17", "00:10:00", "00:40:00", { visit_id: "v" })];
    expect(numbers(split(rows, "2026-12-16T18:30:00Z").upcoming)).toEqual([["1", "2"]]);
    expect(numbers(split(rows, "2026-12-16T19:00:00Z").past)).toEqual([["1", "2"]]);
  });

  it("never merges the same visit_id across studios, or rows without one", () => {
    const b = [row("1", "2027-01-01", "10:00:00", "11:00:00", { visit_id: "v" })];
    expect(splitAppointments([{ slug: "a", bookings: b }, { slug: "b", bookings: b }], new Date("2026-12-16")).upcoming).toHaveLength(2);
    expect(split([row("1", "2027-01-01", "10:00:00", "11:00:00", { visit_id: null }), row("2", "2027-01-01", "10:00:00", "11:00:00", { visit_id: null })], "2026-12-16").upcoming).toHaveLength(2);
  });

  it("leaves an already cancelled service out of what a cancel touches", () => {
    const rows = [row("1", "2027-01-01", "10:00:00", "11:00:00", { visit_id: "v", status: "Cancelled" }), row("2", "2027-01-01", "11:00:00", "12:00:00", { visit_id: "v" })];
    const [visit] = split(rows, "2026-12-16").upcoming;
    expect(visit.active.map((r) => r.booking_number)).toEqual(["2"]);
  });
});

const visitWith = (extra: LookupRow) => split([row("1", "2027-04-22", "10:00:00", "11:00:00", extra)], "2026-12-16").upcoming[0];

describe("selfServiceOf", () => {
  it("is null for a row without self_service (bookX not deployed yet)", () => {
    expect(selfServiceOf(visitWith({}))).toBeNull();
    expect(selfServiceOf(visitWith({ self_service: null }))).toBeNull();
  });

  it("allows cancelling only on an explicit can_cancel: true", () => {
    expect(selfServiceOf(visitWith({ self_service: { can_cancel: true } }))?.canCancel).toBe(true);
    for (const can_cancel of [false, "true", 1, undefined]) expect(selfServiceOf(visitWith({ self_service: { can_cancel } }))?.canCancel).toBe(false);
  });

  it("takes the phone and branch id from the row, and the hours from the deadline", () => {
    const s = selfServiceOf(visitWith({ branch: { id: "b1", phone: "+9771" }, self_service: { can_cancel: false, reason: "TOO_LATE", cancel_deadline: "2027-04-21T16:15:00+00:00" } }));
    expect(s).toEqual({ canCancel: false, reason: "TOO_LATE", cutoffHours: 12, phone: "+9771", branchId: "b1" });
  });

  it.each(["2027-04-21T16:45:00+00:00", "2027-04-22T04:15:00+00:00", "2027-04-23T04:15:00+00:00", "2027-01-01T04:15:00+00:00", "not a date"])("says no number of hours for a deadline that gives an odd one (%s)", (cancel_deadline) => {
    expect(selfServiceOf(visitWith({ self_service: { can_cancel: false, reason: "TOO_LATE", cancel_deadline } }))?.cutoffHours).toBeNull();
  });

  it("counts the hours back from the visit's earliest service", () => {
    const self_service = { can_cancel: false, reason: "TOO_LATE", cancel_deadline: "2027-04-21T16:15:00+00:00" };
    const rows = [row("2", "2027-04-22", "13:00:00", "14:00:00", { visit_id: "v", self_service }), row("1", "2027-04-22", "10:00:00", "11:00:00", { visit_id: "v", self_service })];
    expect(selfServiceOf(split(rows, "2026-12-16").upcoming[0])?.cutoffHours).toBe(12);
  });

  it("has no hours without a usable deadline, and no phone when it is null", () => {
    const s = selfServiceOf(visitWith({ branch: { id: "b1", phone: null }, self_service: { can_cancel: false, reason: "TOO_LATE", cancel_deadline: null } }));
    expect(s).toMatchObject({ cutoffHours: null, phone: null });
  });
});

describe("reasonLine", () => {
  it.each([
    ["TOO_LATE", 12, "Online cancelling closes 12 hours before the appointment."],
    ["TOO_LATE", 1, "Online cancelling closes 1 hour before the appointment."],
    ["TOO_LATE", null, "It’s too close to the appointment to cancel online."],
    ["PAID", null, "This booking has a payment on it, so the studio has to cancel it for you."],
    ["STARTED", null, "This visit has already started, so it can’t be cancelled online."],
    ["LOCKED", null, "The studio has closed its books for this day, so it can’t be cancelled online."],
    ["NOT_MARKETPLACE", null, "This booking isn’t set up for cancelling online."],
    ["SELF_SERVICE_OFF", null, "This studio doesn’t take cancellations online."],
    ["NOT_UPCOMING", null, "There’s nothing left to cancel here. It may already be cancelled, or the time has passed."],
    ["SERVER_MISCONFIGURED", null, "Cancelling online is temporarily unavailable."],
    ["SOMETHING_NEW", null, "This booking can’t be cancelled online."],
    [null, null, "This booking can’t be cancelled online."],
  ])("%s (%s)", (code, hours, line) => {
    expect(reasonLine(code, hours)).toBe(line);
  });
});

describe("createCanceller", () => {
  afterEach(() => vi.unstubAllGlobals());

  type Answer = { status?: number; body: unknown } | "drop" | "html";
  function setup(...answers: Answer[]) {
    const sent: Record<string, string>[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url).toBe("/api/booking/cancel");
      sent.push(JSON.parse(String(init.body)));
      const a = answers.shift()!;
      if (a === "drop") throw new TypeError("Failed to fetch");
      if (a === "html") return new Response("<html>Bad gateway</html>", { status: 502 });
      return Response.json(a.body, { status: a.status ?? 200 });
    });
    let n = 0;
    return { sent, cancel: createCanceller(() => `key-${++n}`) };
  }
  const visit = (no: string) => split([row(no, "2027-01-01", "10:00:00", "11:00:00")], "2026-12-16").upcoming[0];
  const ok = { body: { ok: true, alreadyCancelled: false } };
  const no = (errorCode: string, status = 200): Answer => ({ status, body: { ok: false, errorCode, message: "", phone: null, cutoffHours: null } });

  it("sends only the studio, a booking number, the key and the start shown", async () => {
    const { sent, cancel } = setup(ok);
    await cancel(visit("BK-1"));
    expect(sent).toEqual([{ providerSlug: "sami", bookingNumber: "BK-1", idempotencyKey: "key-1", expectedStart: "2027-01-01T10:00" }]);
  });

  it.each<[string, LookupRow[], string]>([
    ["one service", [row("1", "2027-01-05", "14:30:00", "15:30:00")], "2027-01-05T14:30"],
    ["a visit, rows out of order", [row("2", "2027-01-05", "11:15:00", "12:00:00", { visit_id: "v" }), row("1", "2027-01-05", "10:15:00", "11:15:00", { visit_id: "v" })], "2027-01-05T10:15"],
    ["a visit whose first service is already cancelled", [row("1", "2027-01-05", "10:15:00", "11:15:00", { visit_id: "v", status: "Cancelled" }), row("2", "2027-01-05", "11:15:00", "12:00:00", { visit_id: "v" })], "2027-01-05T11:15"],
  ])("expectedStart is the start the sheet shows: %s", async (_, rows, expected) => {
    const { sent, cancel } = setup(ok);
    const [shown] = split(rows, "2026-12-16").upcoming;
    // The sheet prints visit.active[0]'s date and start_time.
    expect(`${shown.active[0].date}T${String(shown.active[0].start_time).slice(0, 5)}`).toBe(expected);
    await cancel(shown);
    expect(sent[0].expectedStart).toBe(expected);
  });

  it.each<[string, LookupRow]>([
    ["no date", { booking_number: "1", start_time: "10:00:00" }],
    ["no time", { booking_number: "1", date: "2027-01-05" }],
    ["a time we can't read", { booking_number: "1", date: "2027-01-05", start_time: "morning" }],
  ])("leaves expectedStart out with %s", async (_, only) => {
    const { sent, cancel } = setup(ok);
    await cancel({ key: "k", slug: "sami", rows: [only], active: [only] });
    expect(sent[0]).not.toHaveProperty("expectedStart");
  });

  it("reads expectedStart again on every attempt, under the same key", async () => {
    const { sent, cancel } = setup("drop", ok);
    const before = visit("BK-1");
    await cancel(before);
    await cancel({ ...before, active: [{ ...before.active[0], start_time: "16:45:00" }] });
    expect(sent.map((s) => [s.idempotencyKey, s.expectedStart])).toEqual([["key-1", "2027-01-01T10:00"], ["key-1", "2027-01-01T16:45"]]);
  });

  it("after BOOKING_CHANGED, the next cancel has a new key and the new start", async () => {
    const { sent, cancel } = setup(no("BOOKING_CHANGED"), ok);
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "refused", code: "BOOKING_CHANGED", phone: null, cutoffHours: null });
    await cancel(split([row("BK-1", "2027-01-02", "15:30:00", "16:30:00")], "2026-12-16").upcoming[0]);
    expect(sent.map((s) => [s.idempotencyKey, s.expectedStart])).toEqual([["key-1", "2027-01-01T10:00"], ["key-2", "2027-01-02T15:30"]]);
  });

  it.each<[string, Answer]>([
    ["network failure", "drop"],
    ["a reply that isn't JSON", "html"],
    ["null", { body: null }],
    ["UNREACHABLE", no("UNREACHABLE")],
    ["UNEXPECTED_ERROR", no("UNEXPECTED_ERROR")],
    ["RETRY", no("RETRY")],
    ["a code we don't know", no("SOMETHING_NEW")],
  ])("a lost answer (%s) is never cancelled, and Try again sends the same key", async (_, answer) => {
    const { sent, cancel } = setup(answer, answer, ok);
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "unconfirmed" });
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "unconfirmed" });
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "cancelled" });
    expect(sent.map((s) => s.idempotencyKey)).toEqual(["key-1", "key-1", "key-1"]);
  });

  it("uses a new key for another booking, and keeps the first one's", async () => {
    const { sent, cancel } = setup("drop", ok, ok);
    await cancel(visit("BK-1"));
    await cancel(visit("BK-2"));
    await cancel(visit("BK-1"));
    expect(sent.map((s) => s.idempotencyKey)).toEqual(["key-1", "key-2", "key-1"]);
  });

  it("retries with the same booking number even if the visit's first service changed", async () => {
    const { sent, cancel } = setup("drop", ok);
    const before = split([row("BK-1", "2027-01-01", "10:00:00", "11:00:00", { visit_id: "v" }), row("BK-2", "2027-01-01", "11:00:00", "12:00:00", { visit_id: "v" })], "2026-12-16").upcoming[0];
    await cancel(before);
    await cancel({ ...before, active: before.active.slice(1) });
    expect(sent[1]).toEqual({ ...sent[0], expectedStart: "2027-01-01T11:00" });
  });

  it.each(["TOO_LATE", "PAID", "STARTED", "NOT_UPCOMING", "LOCKED", "SELF_SERVICE_OFF", "BOOKING_NOT_FOUND", "IDEMPOTENCY_KEY_CONFLICT", "SERVER_MISCONFIGURED"])("%s is a definite refusal: the next try gets a new key", async (code) => {
    const { sent, cancel } = setup(no(code, code === "SERVER_MISCONFIGURED" ? 503 : 200), ok);
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "refused", code, phone: null, cutoffHours: null });
    await cancel(visit("BK-1"));
    expect(sent.map((s) => s.idempotencyKey)).toEqual(["key-1", "key-2"]);
  });

  it("passes a refusal's phone and hours on", async () => {
    const { cancel } = setup({ body: { ok: false, errorCode: "TOO_LATE", phone: "+9772", cutoffHours: 6 } });
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "refused", code: "TOO_LATE", phone: "+9772", cutoffHours: 6 });
  });

  it("UNAUTHENTICATED (a 401 with a body) asks to log in and keeps the key", async () => {
    const { sent, cancel } = setup("drop", no("UNAUTHENTICATED", 401), ok);
    await cancel(visit("BK-1"));
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "signed-out" });
    await cancel(visit("BK-1"));
    expect(new Set(sent.map((s) => s.idempotencyKey))).toEqual(new Set(["key-1"]));
  });

  it("alreadyCancelled counts as cancelled", async () => {
    const { cancel } = setup({ body: { ok: true, alreadyCancelled: true } });
    expect(await cancel(visit("BK-1"))).toEqual({ kind: "cancelled" });
  });
});
