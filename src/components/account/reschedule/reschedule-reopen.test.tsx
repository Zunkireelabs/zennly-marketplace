import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Provider } from "@/lib/providers";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("@/components/booking/flow", () => ({ useBookFlow: () => ({}) }));
let userId = "u1";
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: { id: userId }, openLogin: () => {} }) }));
// The old number is gone from the list, as it is after a real move.
vi.mock("@/components/account/account-data-provider", () => ({
  useStudioHistory: () => ({ results: { sami: { reachable: true, bookings: [] } }, reload: async () => true }),
}));

import { RescheduleFlow } from "./reschedule-flow";
import { moves } from "@/lib/account/reschedule";

const provider = { name: "Sami's", image: "", engineProviderId: "org" } as unknown as Provider;
const moved = { bookingNumber: "ZB-9", previousBookingNumber: "ZB-1", start: "2099-12-19T11:30:00+05:45", end: "2099-12-19T12:30:00+05:45", professional: { id: "t1", name: "Anita Gurung" }, services: [{ name: "Brow Lamination", start: "2099-12-19T11:30:00+05:45", professional: "Anita Gurung" }], price: { old: 2500, new: 2500, changed: false }, movesLeft: 1, replayed: false };
const rows = [{ serviceId: "s1", name: "Brow Lamination", minutes: 60, personId: "t1", personName: "Anita Gurung", price: 2500, date: "2099-12-18", start: "14:00" }];
const ask = { studio: "sami", bookingNumber: "ZB-1", newDate: "2099-12-19", newStart: "11:30", professionalId: "t1", expectedPrice: 2500, expectedStarts: ["2099-12-18T14:00"] };

// The customer left before bookX answered: the answer lands with nothing on screen waiting for it.
async function moveAndLeave(user: string) {
  vi.stubGlobal("fetch", async () => ({ status: 200, json: async () => ({ ok: true, moved }) }));
  await moves.move(user, ask, { rows, studioName: "Sami's", studioImage: null }, async () => true);
}
const open = (number = "ZB-1") => renderToStaticMarkup(<RescheduleFlow slug="sami" bookingNumber={number} provider={provider} seed={null} />);

beforeEach(() => {
  userId = "u1";
});
afterEach(() => {
  for (const u of ["u1", "u2"]) for (const k of moves.get(u)) moves.dismiss(u, k.key);
  vi.unstubAllGlobals();
});

describe("reopening the old link after leaving mid-move (ZMKT-129 AC2, AC4)", () => {
  it("baseline: with nothing kept, the old number is simply gone", () => {
    expect(open()).toContain("We couldn’t find that booking");
  });

  it("shows the Done screen for that move: new number, new time, what it was", async () => {
    await moveAndLeave("u1");
    const html = open();
    expect(html).toContain("Your booking is rescheduled");
    expect(html).toContain("ZB-9");
    expect(html).toContain("Sat 19 Dec 2099 at 11:30 AM");
    expect(html).toContain("Was: Fri 18 Dec 2099 at 2:00 PM with Anita Gurung.");
    expect(html).not.toContain("We couldn’t find that booking");
  });

  it("only for that studio and that old number", async () => {
    await moveAndLeave("u1");
    expect(open("ZB-77")).toContain("We couldn’t find that booking");
  });

  it("not for a different account signed in in the same tab", async () => {
    await moveAndLeave("u1");
    userId = "u2";
    expect(open()).toContain("We couldn’t find that booking");
  });

  it("not once it has been seen", async () => {
    await moveAndLeave("u1");
    moves.markSeen("u1", "sami:ZB-1");
    expect(open()).toContain("We couldn’t find that booking");
  });
});
