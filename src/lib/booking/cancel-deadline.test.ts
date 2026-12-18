import { describe, expect, it } from "vitest";
import { cancelDeadline, cancelLine, readCancelCutoff } from "./cancel-deadline";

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
