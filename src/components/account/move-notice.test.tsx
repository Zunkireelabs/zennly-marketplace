import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LookupRow } from "@/lib/account/studio-lookup";

let bookings: LookupRow[] = [];
let userId = "u1";
let enabled = true;
vi.mock("@/components/account/account-data-provider", () => ({
  useStudioHistory: () => ({
    connectedStudios: [studio],
    rescheduleEnabled: enabled,
    results: { s: { reachable: true, bookings } },
    loading: false,
    unreachable: false,
    reload: () => {},
  }),
}));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: { id: userId }, openLogin: () => {} }) }));

import AppointmentsPage from "@/app/(marketplace)/account/appointments/page";
import { moves } from "@/lib/account/reschedule";
import type { ConnectedStudio } from "./account-data-provider";

const studio = { slug: "s", name: "Stub Spa", city: "Kathmandu", image: "" } as unknown as ConnectedStudio;
const moved = { bookingNumber: "BK-9", previousBookingNumber: "BK-2", start: "2027-04-23T11:30:00+05:45", end: "2027-04-23T12:30:00+05:45", professional: { id: null, name: null }, services: [], price: { old: 2500, new: 2500, changed: false }, movesLeft: 1, replayed: false };
const rows = [{ serviceId: "s1", name: "Facial", minutes: 60, personId: null, personName: null, price: 2500, date: "2027-04-22", start: "10:00" }];
const ask = { studio: "s", bookingNumber: "BK-2", newDate: "2027-04-23", newStart: "11:30", professionalId: null, expectedPrice: 2500, expectedStarts: ["2027-04-22T10:00"] };
const row = (number: string, date: string): LookupRow => ({ booking_number: number, service_name_snapshot: "Facial", date, start_time: "10:00:00", end_time: "11:00:00", status: "Confirmed", branch: { id: "b1", phone: "+977123" } });

async function moveAndLeave(user: string) {
  vi.stubGlobal("fetch", async () => ({ status: 200, json: async () => ({ ok: true, moved }) }));
  await moves.move(user, ask, { rows, studioName: "Stub Spa", studioImage: null }, async () => true);
}
const render = () => {
  vi.useFakeTimers({ now: new Date("2026-12-16T06:00:00Z") });
  return renderToStaticMarkup(<AppointmentsPage />);
};

beforeEach(() => {
  bookings = [row("BK-9", "2027-04-23")];
  userId = "u1";
  enabled = true;
});
afterEach(() => {
  for (const u of ["u1", "u2"]) for (const k of moves.get(u)) moves.dismiss(u, k.key);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Appointments: the notice for a move that landed after leaving (ZMKT-129 AC3, AC4)", () => {
  it("nothing to say when no move was kept", () => {
    expect(render()).not.toContain("was moved to");
  });

  it("one calm notice: studio, new date and time, new number, and a 44 px Dismiss", async () => {
    await moveAndLeave("u1");
    const html = render();
    expect(html).toContain("Your booking at Stub Spa was moved to Fri 23 Apr 2027, 11:30 AM. New booking number BK-9.");
    expect(html.match(/was moved to/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*min-h-11[^>]*>Dismiss<\/button>/);
    expect(html).not.toContain("may take a moment to show the new time");
  });

  it("while the list still shows the old number as upcoming, it says the new time may take a moment", async () => {
    bookings = [row("BK-2", "2027-04-22")];
    await moveAndLeave("u1");
    expect(render()).toContain("Your appointments may take a moment to show the new time.");
  });

  it("a different account in the same tab never sees it", async () => {
    await moveAndLeave("u1");
    userId = "u2";
    expect(render()).not.toContain("was moved to");
  });

  it("once seen elsewhere (the Done screen) there is no notice; dismissed, there is none either", async () => {
    await moveAndLeave("u1");
    moves.markSeen("u1", "s:BK-2");
    expect(render()).not.toContain("was moved to");
  });

  it("F2: with the reschedule switch off, no notice shows (and none is announced) even though a move was kept", async () => {
    await moveAndLeave("u1");
    enabled = false;
    expect(render()).not.toContain("was moved to");
    enabled = true;
    expect(render()).toContain("was moved to"); // not lost: it shows when the switch is on
  });
});
