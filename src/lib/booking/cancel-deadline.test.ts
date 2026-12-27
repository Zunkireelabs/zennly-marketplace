import { describe, expect, it } from "vitest";
import { branchCancelAnswer, cancelDeadline, cancelLine, moveNote, readCancelCutoff, readRescheduleCutoff, studioCancelPolicy, studioCancelText } from "./cancel-deadline";

// 20 Dec 2026, 14:00 in Kathmandu (+05:45) is 08:15 UTC; 12 hours before is 19 Dec 20:15 UTC.
const DATE = "2026-12-20";
const TIME = "14:00:00";
const AT = Date.parse("2026-12-19T20:15:00Z");

describe("cancelDeadline", () => {
  it("before and exactly at the deadline it is open; a second after it is not", () => {
    expect(cancelDeadline(12, DATE, TIME, AT - 1000)).toEqual({ open: true, text: "You can cancel online up to 12 hours before." });
    expect(cancelDeadline(12, DATE, TIME, AT)?.open).toBe(true);
    expect(cancelDeadline(12, DATE, TIME, AT + 1000)).toEqual({ open: false, text: "This booking can't be cancelled online." });
  });
  it("cutoff 0 is until it starts, on Kathmandu's clock", () => {
    const start = Date.parse("2026-12-20T08:15:00Z");
    expect(cancelDeadline(0, DATE, "14:00", start)?.text).toBe("You can cancel online until it starts.");
    expect(cancelDeadline(0, DATE, "14:00", start + 1000)?.open).toBe(false);
  });
  it("one hour is singular", () => {
    expect(cancelDeadline(1, DATE, TIME, AT)?.text).toBe("You can cancel online up to 1 hour before.");
  });
  it("says nothing when off or when there is no date or time", () => {
    expect(cancelDeadline(null, DATE, TIME, AT)).toBeNull();
    expect(cancelDeadline(undefined, DATE, TIME, AT)).toBeNull();
    expect(cancelDeadline(12, null, TIME, AT)).toBeNull();
    expect(cancelDeadline(12, DATE, undefined, AT)).toBeNull();
    expect(cancelDeadline(12, "soon", TIME, AT)).toBeNull();
  });
});

describe("cancelLine", () => {
  it("off: today's text, unchanged", () => {
    expect(cancelLine(null, DATE, TIME, "01-5555555", AT)).toBe("To change or cancel, contact the studio on 01-5555555.");
    expect(cancelLine(null, DATE, TIME, null, AT)).toBe("To change or cancel, contact the studio.");
  });
  it("open and past", () => {
    expect(cancelLine(12, DATE, TIME, "01-5555555", AT)).toBe("You can cancel online up to 12 hours before. To change it, contact the studio on 01-5555555.");
    expect(cancelLine(12, DATE, TIME, null, AT + 1000)).toBe("This booking can't be cancelled online. To change or cancel, contact the studio.");
  });
});

describe("readCancelCutoff", () => {
  it("is on only for enabled true with a number of hours", () => {
    expect(readCancelCutoff({ customer_cancel: { enabled: true, cutoff_hours: 12 } })).toBe(12);
    expect(readCancelCutoff({ customer_cancel: { enabled: true, cutoff_hours: 0 } })).toBe(0);
    for (const odd of [null, {}, { customer_cancel: null }, { customer_cancel: { enabled: false, cutoff_hours: 12 } }, { customer_cancel: { enabled: true } }, { customer_cancel: { enabled: true, cutoff_hours: -1 } }, { customer_cancel: { enabled: true, cutoff_hours: "12" } }]) {
      expect(readCancelCutoff(odd)).toBeNull();
    }
  });
});

// ZMKT-178: the four on/off mixes, with the same and different hours.
describe("cancel and reschedule together", () => {
  const contact = "contact the studio";
  it.each([
    [null, null, "To change or cancel, contact the studio.", "To change or cancel, contact the studio."],
    [12, null, "You can cancel online up to 12 hours before. To change your booking, contact the studio.", "You can cancel online up to 12 hours before. Sign in to your Zennly account and open Appointments. To change your booking, contact the studio."],
    [null, 6, "You can reschedule online up to 6 hours before. To cancel, contact the studio.", "You can reschedule online up to 6 hours before. Sign in to your Zennly account and open Appointments. To cancel, contact the studio."],
    [12, 6, "You can cancel online up to 12 hours before. You can reschedule online up to 6 hours before.", "You can cancel online up to 12 hours before. You can reschedule online up to 6 hours before. Sign in to your Zennly account and open Appointments. If you need help, contact the studio."],
    [0, 0, "You can cancel or reschedule online until it starts.", "You can cancel or reschedule online until it starts. Sign in to your Zennly account and open Appointments. If you need help, contact the studio."],
  ])("cancel %s, reschedule %s", (c, r, studio, branch) => {
    expect(studioCancelText(c, r)).toBe(studio);
    expect(branchCancelAnswer(c, r, contact)).toBe(branch);
  });

  it("policy list: each side's own hours, one rule when they match", () => {
    expect(studioCancelPolicy(12, 1)).toEqual([
      "Up to 12 hours before: cancel online in Appointments in your account.",
      "Less than 12 hours before: contact the studio to cancel.",
      "Up to 1 hour before: reschedule online in Appointments in your account.",
      "Less than 1 hour before: contact the studio to reschedule.",
      "Services booked together are cancelled or rescheduled together.",
      "If you've already paid, contact the studio to cancel or reschedule.",
    ]);
    expect(studioCancelPolicy(12, 12).slice(0, 2)).toEqual(["Up to 12 hours before: cancel or reschedule online in Appointments in your account.", "Less than 12 hours before: contact the studio."]);
    expect(studioCancelPolicy(null, 0)).toEqual([
      "Until it starts: reschedule online in Appointments in your account.",
      "Services booked together are rescheduled together.",
      "If you've already paid, contact the studio to reschedule.",
      "To cancel, contact the studio.",
    ]);
  });

  // AT is exactly 12 hours before the start: a 12-hour side is open then and closed a second later.
  it.each([
    [12, 12, AT, "You can cancel or reschedule online up to 12 hours before."],
    [12, 6, AT + 1000, "This booking can't be cancelled online. You can reschedule online up to 6 hours before. To cancel, contact the studio."],
    [6, 12, AT + 1000, "You can cancel online up to 6 hours before. To change it, contact the studio."],
    [12, 12, AT + 1000, "This booking can't be cancelled or rescheduled online. To change or cancel, contact the studio."],
    [null, 6, AT, "You can reschedule online up to 6 hours before. To cancel, contact the studio."],
    [null, 12, AT + 1000, "This booking can't be rescheduled online. To change or cancel, contact the studio."],
  ])("booked time: cancel %s, reschedule %s", (c, r, now, text) => {
    expect(moveNote(c, r, DATE, TIME, null, now)).toBe(text);
    expect(cancelLine(c, DATE, TIME, null, now, r)).toBe(text);
  });

  it("rescheduling off or no time: nothing new to say", () => {
    expect(moveNote(12, null, DATE, TIME, null, AT)).toBeNull();
    expect(cancelLine(12, null, null, null, AT, 6)).toBe("To change or cancel, contact the studio.");
  });

  it("reads customer_reschedule, apart from customer_cancel", () => {
    const settings = { customer_cancel: { enabled: false, cutoff_hours: 12 }, customer_reschedule: { enabled: true, cutoff_hours: 2 } };
    expect(readRescheduleCutoff(settings)).toBe(2);
    expect(readCancelCutoff(settings)).toBeNull();
    expect(readRescheduleCutoff({})).toBeNull();
  });
});
