import { track } from "@/lib/analytics/track";
import { BOOKING_UNAVAILABLE } from "@/lib/booking/availability";
import { bookUrl } from "@/lib/booking/booking-route";
import { engineBookingEnabled } from "@/lib/booking/engine-flag";
import type { Provider } from "@/lib/providers";

/**
 * The single entry point behind every Book button. Components never build a booking URL
 * themselves; they call this.
 */

export type ForWhom = { kind: "me" } | { kind: "other"; name: string };

export type BookingSelection = { serviceIds: string[] };

export type StartBookingInput = {
  provider: Provider;
  selection: BookingSelection;
  forWhom?: ForWhom;
};

export type StartBookingResult =
  /** A studio with no bookX link: the caller opens the in-page demo drawer. */
  | { kind: "drawer" }
  /** A connected studio: the caller continues in the same tab at the studio's booking pages. */
  | { kind: "page"; url: string }
  /** A connected studio while online booking is switched off. Nothing opens (ZMKT-106). */
  | { kind: "blocked"; reason: string };

export function startBooking({ provider, selection, forWhom }: StartBookingInput): StartBookingResult {
  track("book_clicked", {
    slug: provider.slug,
    service_count: selection.serviceIds.length,
    for_whom: forWhom?.kind ?? "me",
  });

  if (!provider.engineProviderId) return { kind: "drawer" };
  // Never to bookX's own pages: they redirect back to this listing, so the customer would loop.
  if (!engineBookingEnabled()) return { kind: "blocked", reason: BOOKING_UNAVAILABLE };

  // The chosen service, if any, travels in the URL so a refresh keeps it. ZMKT-58: a one-branch
  // studio goes straight to Services with its branch, never through /book's redirect. A branch that
  // has since gone, or a second one added, is handled by the Services step.
  const service = selection.serviceIds[0];
  const branch = provider.bookBranchId;
  const url = branch ? bookUrl(provider.slug, "services", { branch, service }) : bookUrl(provider.slug, "location", { service });
  return { kind: "page", url };
}
