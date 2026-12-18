import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Provider } from "@/lib/providers";

vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: (id?: string) => !!id }));
let provider: Provider;
vi.mock("./provider-shell", () => ({
  useProviderUi: () => ({ provider, availability: { state: "live" }, selectedServices: [], totalPrice: 0, totalMinutes: 0, openBooking: () => {} }),
}));

import { BookingCard } from "./booking-card";
import { Policies } from "./sections";

/** ZMKT-112: Policies, the first FAQ answer and the booking card say the same thing about cancelling. */
function html(cancelCutoffHours: number | undefined, engineProviderId: string | undefined = "spa") {
  provider = { slug: "s", name: "S", modality: "Spa", location: "Patan", engineProviderId, cancelCutoffHours } as unknown as Provider;
  const text = (s: string) => s.replace(/<!-- -->/g, "").replace(/&#x27;/g, "'");
  return { policies: text(renderToStaticMarkup(<Policies provider={provider} />)), card: text(renderToStaticMarkup(<BookingCard />)) };
}

describe("cancellation wording on the studio page", () => {
  it.each([
    [12, "12 hours"],
    [1, "1 hour"],
  ])("on at %i", (h, words) => {
    const { policies, card } = html(h);
    expect(policies).toContain(`<li>Up to ${words} before: cancel online in Appointments in your account.</li><li>Less than ${words} before: contact the studio.</li><li>Services booked together are cancelled together.</li><li>If you've already paid, contact the studio to cancel.</li><li>To change your booking, contact the studio.</li>`);
    expect(policies).toContain(`on screen. You can cancel online up to ${words} before. To change your booking, contact the studio.</p>`);
    expect(policies).not.toContain("Cancellation policy");
    expect(card).toContain(`You pay at the studio. You can cancel online up to ${words} before. To change your booking, contact the studio.`);
  });

  it("on at 0: until it starts, no 'less than' line", () => {
    const { policies, card } = html(0);
    expect(policies).toContain("<li>Until it starts: cancel online in Appointments in your account.</li><li>Services booked together");
    expect(policies).not.toContain("Less than");
    expect(card).toContain("You can cancel online until it starts. To change your booking, contact the studio.");
  });

  it("off, missing or unread: contact the studio, nothing about cancelling online", () => {
    const { policies, card } = html(undefined);
    expect(policies).toContain("You pay at the studio. To change or cancel, contact the studio.</p>");
    expect(policies).toContain("on screen. To change or cancel, contact the studio.</p>");
    expect(card).toContain("You pay at the studio. To change or cancel, contact the studio.");
    expect(policies + card).not.toMatch(/online|Appointments/);
  });

  it("a demo studio keeps its refund tiers and card line", () => {
    const { policies, card } = html(undefined, "");
    expect(policies).toContain("24 hours or more before");
    expect(policies).toContain("The studio holds your slot until your visit.");
    expect(card).toContain("Free cancellation until 24 hours before. You pay at the studio.");
  });
});
