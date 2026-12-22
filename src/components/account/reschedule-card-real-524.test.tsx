import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import real from "@/lib/account/fixtures/lookup-524-reply.json";
import { splitAppointments } from "@/lib/account/appointments";
import { rescheduleInfoOf } from "@/lib/account/reschedule";
import { lookupOne } from "@/lib/account/studio-lookup-fetch";
import { mergeLookupResults, type LookupResult, type LookupRow } from "@/lib/account/studio-lookup";

// ZMKT-123: the card against a REAL reply of bookX's marketplace_lookup_customer (migration 524, made-up data,
// scratch DB, taken 2026-12-17 17:21 UTC). Assumption: the edge function sends the RPC result as its 200 body, unwrapped.
// Dates in the reply are fixed strings, so the clock is fixed to the moment the reply was taken.
let result: LookupResult;
let rescheduleEnabled = true;
vi.mock("@/components/account/account-data-provider", () => ({
  useStudioHistory: () => ({
    connectedStudios: [studio],
    rescheduleEnabled,
    results: { s: result },
    loading: false,
    unreachable: false,
    reload: () => {},
  }),
}));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: { id: "u" }, openLogin: () => {} }) }));

import AppointmentsPage from "@/app/(marketplace)/account/appointments/page";
import type { ConnectedStudio } from "./account-data-provider";

const studio = { slug: "s", name: "Fixture Spa", city: "Kathmandu", image: "" } as unknown as ConnectedStudio;
const NOW = new Date("2026-12-17T17:21:00Z");

/** The real reply, through the same code the studio-history route runs: lookupOne (its fetch answered with the reply), then the merge, then JSON as the route sends it. */
async function lookedUp(): Promise<LookupResult> {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(real), { status: 200 })));
  const one = await lookupOne("fixture-spa", "customer@example.test", "https://x.test/functions/v1", "secret");
  return JSON.parse(JSON.stringify(mergeLookupResults([one])));
}

const rowsOf = (...numbers: string[]) => result.bookings.filter((b) => numbers.includes(String(b.booking_number)));
function render(numbers: string[], enabled = true) {
  const all = result;
  result = { ...all, bookings: rowsOf(...numbers) };
  rescheduleEnabled = enabled;
  try {
    return renderToStaticMarkup(<AppointmentsPage />);
  } finally {
    result = all;
  }
}
const visitOf = (n: string) => {
  const { upcoming, past } = splitAppointments([{ slug: "s", bookings: rowsOf(n) as LookupRow[] }], NOW);
  return { visit: [...upcoming, ...past][0], upcoming: upcoming.length === 1 };
};

const PAID_MOVE = "This booking has a payment on it, so the studio has to move it for you.";
const PAID_CANCEL = "This booking has a payment on it, so the studio has to cancel it for you.";
const PAID_BOTH = "This booking has a payment on it, so the studio has to cancel or move it for you.";

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  result = await lookedUp();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Appointments card against the real migration-524 reply (ZMKT-123)", () => {
  it("the reply gets through the parser whole: 11 rows, studio found, reachable", () => {
    expect(result.found).toBe(true);
    expect(result.reachable).toBe(true);
    expect(result.bookings).toHaveLength(11);
    expect(result.bookings.every((b) => b.reschedule && typeof b.reschedule === "object")).toBe(true);
  });

  it("the page shows 10 cards: the two-service visit is ONE card; cancelled and completed sit under Past", () => {
    const { upcoming, past } = splitAppointments([{ slug: "s", bookings: result.bookings }], NOW);
    expect(upcoming.map((v) => v.rows.map((r) => r.booking_number))).toEqual([
      ["BK-20261218-0001"],
      ["BK-20261222-0001"],
      ["BK-20261224-0001"],
      ["BK-20261225-0001", "BK-20261225-0002"],
      ["BK-20261226-0001"],
      ["BK-20261226-0002"],
      ["BK-20261228-0001"],
      ["BK-20261229-0001"],
    ]);
    expect(past.map((v) => v.rows[0].booking_number)).toEqual(["BK-20261227-0001", "BK-20261207-0001"]);
    expect(render(result.bookings.map((b) => String(b.booking_number))).match(/>Reschedule<\/a>/g)).toHaveLength(4);
  });

  it("BK-20261222-0001, the plain movable one: Reschedule and Cancel, no reason line", () => {
    const html = render(["BK-20261222-0001"]);
    expect(html).toContain('href="/account/appointments/reschedule/BK-20261222-0001?studio=s"');
    expect(html).toContain(">Cancel booking</button>");
    expect(html).not.toContain("Contact Fixture Spa");
    const info = rescheduleInfoOf(visitOf("BK-20261222-0001").visit);
    expect(info).toMatchObject({ allowed: true, known: true, reason: null, mode: "full", movesLeft: 2, cutoffHours: 2, branchId: "fa000000-0000-0000-0000-0000000000a1" });
  });

  it("BK-20261228-0001 (1 move left): Reschedule shown", () => {
    const html = render(["BK-20261228-0001"]);
    expect(html).toContain(">Reschedule</a>");
    expect(rescheduleInfoOf(visitOf("BK-20261228-0001").visit)).toMatchObject({ allowed: true, movesLeft: 1, mode: "full" });
  });

  it("BK-20261229-0001 (MOVE_LIMIT): no Reschedule; the used-both-reschedules line; Cancel still offered", () => {
    const html = render(["BK-20261229-0001"]);
    expect(html).not.toContain(">Reschedule</a>");
    expect(html).toContain("You’ve already used both online reschedules for this booking.");
    expect(html).toContain(">Cancel booking</button>");
    expect(rescheduleInfoOf(visitOf("BK-20261229-0001").visit)).toMatchObject({ allowed: false, reason: "MOVE_LIMIT", movesLeft: 0 });
  });

  it("BK-20261226-0001 (paid) and BK-20261226-0002 (part-paid): both PAID, no Reschedule, no Cancel, one Contact block", () => {
    for (const n of ["BK-20261226-0001", "BK-20261226-0002"]) {
      const html = render([n]);
      expect(html).not.toContain(">Reschedule</a>");
      expect(html).not.toContain("Cancel booking");
      expect(html).toContain(PAID_BOTH);
      expect(html).not.toContain(PAID_MOVE);
      expect(html).not.toContain(PAID_CANCEL);
      expect(html.match(/Contact Fixture Spa/g)).toHaveLength(1);
      expect(html.match(/href="tel:\+977 ?1 ?5550100|href="tel:/g)).toHaveLength(1);
      expect(rescheduleInfoOf(visitOf(n).visit)).toMatchObject({ allowed: false, reason: "PAID" });
    }
  });

  it("BK-20261218-0001 (TOO_LATE): no Reschedule; the deadline 17 Dec 22:26 on Kathmandu's clock; cancel closes 2 hours before", () => {
    const html = render(["BK-20261218-0001"]);
    expect(html).not.toContain(">Reschedule</a>");
    expect(html).not.toContain("Cancel booking");
    expect(html).toContain("Online rescheduling closed on Thu 17 Dec 2026 at 10:26 PM.");
    expect(html).toContain("Online cancelling closes 2 hours before the appointment.");
    expect(rescheduleInfoOf(visitOf("BK-20261218-0001").visit)).toMatchObject({ allowed: false, reason: "TOO_LATE", cutoffHours: 2 });
  });

  it("the two-service visit BK-20261225-0001/-0002 is ONE card, Reschedule opens on the first, date and time only", () => {
    const html = render(["BK-20261225-0001", "BK-20261225-0002"]);
    expect(html.match(/>Reschedule<\/a>/g)).toHaveLength(1);
    expect(html).toContain('href="/account/appointments/reschedule/BK-20261225-0001?studio=s"');
    expect(html.match(/>Haircut</g)).toHaveLength(1);
    expect(html.match(/>Facial</g)).toHaveLength(1);
    expect(html.match(/Cancel booking/g)).toHaveLength(1);
    const both = splitAppointments([{ slug: "s", bookings: rowsOf("BK-20261225-0001", "BK-20261225-0002") }], NOW).upcoming;
    expect(both).toHaveLength(1);
    expect(rescheduleInfoOf(both[0])).toMatchObject({ allowed: true, mode: "date_time_only", movesLeft: 2 });
  });

  it("BK-20261224-0001 shows 'Rescheduled · was BK-20261223-0001' and can be moved again", () => {
    const html = render(["BK-20261224-0001"]);
    expect(html).toContain("Rescheduled · was BK-20261223-0001");
    expect(html).toContain(">Reschedule</a>");
    expect(render(["BK-20261224-0001"], false)).toContain("Rescheduled · was BK-20261223-0001");
    expect(render(["BK-20261224-0001"], false)).not.toContain(">Reschedule</a>");
  });

  it("BK-20261227-0001 (ALREADY_CANCELLED) and BK-20261207-0001 (NOT_UPCOMING) sit under Past: no Reschedule, no Cancel, no reason line", () => {
    for (const [n, reason] of [["BK-20261227-0001", "ALREADY_CANCELLED"], ["BK-20261207-0001", "NOT_UPCOMING"]]) {
      const html = render([n]);
      expect(html).toContain("Past");
      expect(html).not.toContain(">Reschedule</a>");
      expect(html).not.toContain("Cancel booking");
      expect(html).not.toContain("Contact Fixture Spa");
      const { visit, upcoming } = visitOf(n);
      expect(upcoming).toBe(false);
      // A cancelled visit has no open row, so rescheduleInfoOf has nothing to read (known: false); a Past card never asks.
      expect(rescheduleInfoOf(visit)).toMatchObject(reason === "NOT_UPCOMING" ? { allowed: false, known: true, reason } : { known: false });
    }
  });

  it("with the switch off nothing about rescheduling shows on any card, except 'was BK-…'", () => {
    const html = render(result.bookings.map((b) => String(b.booking_number)), false);
    expect(html).not.toContain(">Reschedule</a>");
    expect(html).not.toContain("rescheduling");
    expect(html).not.toContain("reschedules");
    expect(html).toContain("Rescheduled · was BK-20261223-0001");
  });
});
