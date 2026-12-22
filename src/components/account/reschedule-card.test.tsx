import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LookupRow } from "@/lib/account/studio-lookup";

let bookings: LookupRow[] = [];
let rescheduleEnabled = false;
vi.mock("@/components/account/account-data-provider", () => ({
  useStudioHistory: () => ({
    connectedStudios: [studio],
    rescheduleEnabled,
    results: { s: { reachable: true, bookings } },
    loading: false,
    unreachable: false,
    reload: () => {},
  }),
}));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: { id: "u" }, openLogin: () => {} }) }));

import AppointmentsPage from "@/app/(marketplace)/account/appointments/page";
import type { ConnectedStudio } from "./account-data-provider";

const studio = { slug: "s", name: "Stub Spa", city: "Kathmandu", image: "" } as unknown as ConnectedStudio;
const canCancel = { can_cancel: true, reason: null };
const cannotCancel = { can_cancel: false, reason: "TOO_LATE", cancel_deadline: "2027-04-21T16:15:00+00:00" };
const yes = { can_reschedule: true, reason: null, deadline: "2027-04-22T02:00:00+00:00", mode: "full", moves_left: 2 };
const no = (reason: string, deadline: string | null = null) => ({ can_reschedule: false, reason, deadline, mode: "full", moves_left: 0 });
const row = (extra: LookupRow = {}): LookupRow => ({
  booking_number: "BK-2",
  service_name_snapshot: "Facial",
  date: "2027-04-22",
  start_time: "10:00:00",
  end_time: "11:00:00",
  status: "Confirmed",
  branch: { id: "b1", phone: "+977123" },
  ...extra,
});

function render(rows: LookupRow[], enabled: boolean) {
  vi.useFakeTimers({ now: new Date("2026-12-16T06:00:00Z") });
  bookings = rows;
  rescheduleEnabled = enabled;
  return renderToStaticMarkup(<AppointmentsPage />);
}

beforeEach(() => {
  bookings = [];
  rescheduleEnabled = false;
});
afterEach(() => vi.useRealTimers());

describe("Appointments card: reschedule (ZMKT-123)", () => {
  it("shows Reschedule beside Cancel only with the switch on and can_reschedule true", () => {
    const rows = [row({ self_service: canCancel, reschedule: yes })];
    const on = render(rows, true);
    expect(on).toContain(">Reschedule</a>");
    expect(on).toContain('href="/account/appointments/reschedule/BK-2?studio=s"');
    expect(on).toContain(">Cancel booking</button>");
    expect(render(rows, false)).not.toContain("Reschedule");
    expect(render([row({ self_service: canCancel, reschedule: no("PAID") })], true)).not.toContain(">Reschedule</a>");
    expect(render([row({ self_service: canCancel })], true)).not.toContain("Reschedule"); // bookX without 524
  });

  it("Reschedule shows even when cancel is closed, and the Contact block is not repeated", () => {
    const html = render([row({ self_service: cannotCancel, reschedule: yes })], true);
    expect(html).toContain(">Reschedule</a>");
    expect(html).not.toContain("Cancel booking");
    expect(html.match(/Contact Stub Spa/g)).toHaveLength(1);
  });

  it("gives one reason line per reason, in the one Contact block with one call link", () => {
    const both = render([row({ self_service: cannotCancel, reschedule: no("MOVE_LIMIT") })], true);
    expect(both.match(/Contact Stub Spa/g)).toHaveLength(1);
    expect(both.match(/href="tel:/g)).toHaveLength(1);
    expect(both).toContain("Online cancelling closes");
    expect(both).toContain("You’ve already used both online reschedules for this booking.");

    // Cancel is open, reschedule is not: the reason sits under the Cancel button.
    const onlyMove = render([row({ self_service: canCancel, reschedule: no("PAID") })], true);
    expect(onlyMove).toContain(">Cancel booking</button>");
    expect(onlyMove).toContain("This booking has a payment on it, so the studio has to move it for you.");
    expect(onlyMove.match(/Contact Stub Spa/g)).toHaveLength(1);
  });

  it("ZMKT-128: when cancel and reschedule are both refused as PAID, one line says so; one refused alone keeps its own line", () => {
    const CANCEL = "This booking has a payment on it, so the studio has to cancel it for you.";
    const MOVE = "This booking has a payment on it, so the studio has to move it for you.";
    const BOTH = "This booking has a payment on it, so the studio has to cancel or move it for you.";
    const paidCancel = { can_cancel: false, reason: "PAID" };

    const both = render([row({ self_service: paidCancel, reschedule: no("PAID") })], true);
    expect(both).toContain(BOTH);
    expect(both).not.toContain(CANCEL);
    expect(both).not.toContain(MOVE);
    expect(both.match(/has a payment on it/g)).toHaveLength(1);

    // Only cancel is refused as PAID (reschedule is open): its own line, unchanged.
    const onlyCancel = render([row({ self_service: paidCancel, reschedule: yes })], true);
    expect(onlyCancel).toContain(CANCEL);
    expect(onlyCancel).not.toContain(BOTH);

    // Only reschedule is refused as PAID: its own line, unchanged.
    const onlyMove = render([row({ self_service: canCancel, reschedule: no("PAID") })], true);
    expect(onlyMove).toContain(MOVE);
    expect(onlyMove).not.toContain(BOTH);

    // PAID on one side, another reason on the other: two lines, nothing merged.
    const mixed = render([row({ self_service: paidCancel, reschedule: no("MOVE_LIMIT") })], true);
    expect(mixed).toContain(CANCEL);
    expect(mixed).toContain("You’ve already used both online reschedules for this booking.");
    expect(mixed).not.toContain(BOTH);

    // Switch off: reschedule is not read, so cancel keeps its own line.
    const off = render([row({ self_service: paidCancel, reschedule: no("PAID") })], false);
    expect(off).toContain(CANCEL);
    expect(off).not.toContain(BOTH);
  });

  it("TOO_LATE gives the deadline on Kathmandu's clock", () => {
    const html = render([row({ self_service: canCancel, reschedule: no("TOO_LATE", "2027-04-20T10:30:00+00:00") })], true);
    expect(html).toContain("Online rescheduling closed on Tue 20 Apr 2027 at 4:15 PM.");
  });

  it("shows 'Rescheduled · was BK-…' whenever previous_booking_number is set, switch on or off", () => {
    const rows = [row({ previous_booking_number: "BK-1" })];
    expect(render(rows, true)).toContain("Rescheduled · was BK-1");
    expect(render(rows, false)).toContain("Rescheduled · was BK-1");
    expect(render([row()], true)).not.toContain("was BK");
  });

  it("with the switch off the card is exactly what it was without any reschedule data", () => {
    for (const self_service of [canCancel, cannotCancel, undefined]) {
      for (const r of [yes, no("PAID"), no("TOO_LATE", "2027-04-20T10:30:00+00:00")]) {
        const withData = render([row({ self_service, reschedule: r, previous_booking_number: null })], false);
        const without = render([row({ self_service })], false);
        expect(withData).toBe(without);
      }
    }
  });

  it("switch on but no reschedule data from bookX: the card is exactly what it was", () => {
    for (const self_service of [canCancel, cannotCancel, undefined]) {
      expect(render([row({ self_service })], true)).toBe(render([row({ self_service })], false));
    }
  });
});
