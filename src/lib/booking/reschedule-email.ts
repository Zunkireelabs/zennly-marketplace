import "server-only";
import { formatLookupDate, formatLookupTimeRange } from "@/lib/account/studio-lookup";
import type { Moved } from "./reschedule-contract";
import { claimSend, deliver, releaseSend, emailHtml, esc, firstNameOf, labelTd, npr, rule, str, sub, valueTd } from "./confirmation-email";

/**
 * ZMKT-124: the "your booking has been rescheduled" email. Same look and rules as cancellation-email.ts: sent after the
 * reply, a failure is only logged. Was = what the customer was looking at (bookX checked it against the booking);
 * Now = bookX's own answer to the move.
 */

const ANY = "Any available professional";

export type RescheduleEmailInput = {
  profileFirstName?: string | null;
  studioName?: string | null;
  /** "YYYY-MM-DDTHH:MM" of each open service before the move, the number it had and what it cost. */
  was: { starts: readonly string[]; number: string; price: number };
  moved: Moved;
};

/** "2026-12-22T10:30:00+05:45" or "2026-12-22T10:30" → the studio's date and time as the lookup shows them. */
function when(iso: string): { date?: string; time?: string } {
  return { date: formatLookupDate(iso.slice(0, 10)), time: formatLookupTimeRange(iso.slice(11, 16)) };
}

export function renderBookingReschedule({ profileFirstName, studioName, was, moved }: RescheduleEmailInput): { subject: string; html: string; text: string } {
  const first = firstNameOf(profileFirstName, null);
  const studio = str(studioName);
  const visit = moved.services.length > 1;
  const service = visit ? `${moved.services.length} services` : moved.services[0]?.name;
  const before = when([...was.starts].sort()[0] ?? "");
  const now = when(moved.start);
  const beforeLine = [before.date, before.time].filter(Boolean).join(", ");
  const nowLine = [now.date, now.time].filter(Boolean).join(", ");
  const who = moved.professional.name ?? ANY;

  const subject = service && studio ? `Your booking has been rescheduled: ${service} at ${studio}` : service ? `Your booking has been rescheduled: ${service}` : "Your booking has been rescheduled";
  const line = (label: string, main: string, small: string, last: boolean) =>
    `<tr><td style="${last ? "" : rule}${labelTd}" valign="top">${esc(label)}</td><td style="${last ? "" : rule}${valueTd}" valign="top">${esc(main)}${small ? sub(small) : ""}</td></tr>`;

  const items: [string, string, string][] = [];
  if (beforeLine) items.push(["Was", beforeLine, [`Booking no. ${was.number}`, npr(was.price)].join(" · ")]);
  items.push(["Now", nowLine || "New time", [`Booking no. ${moved.bookingNumber}`, npr(moved.price.new)].join(" · ")]);
  if (visit) for (const s of moved.services) items.push([when(s.start).time ?? "", s.name, s.professional ? `with ${s.professional}` : ""]);
  else items.push(["With", who, ""]);
  if (studio) items.push(["Where", studio, ""]);

  const html = emailHtml({
    preview: `Your booking has been rescheduled${nowLine ? `: ${nowLine}` : ""}.`,
    headline: first ? `Your booking has been rescheduled, ${esc(first)}` : "Your booking has been rescheduled",
    hello: studio ? `We&rsquo;ll see you at ${esc(studio)} at the new time.` : "Your new time is below.",
    badge: "Booking rescheduled",
    service,
    studio,
    date: now.date,
    time: now.time,
    rows: items.map(([label, main, small], i) => line(label, main, small, i === items.length - 1)),
    grey: [],
    cta: "View my appointments",
    didnt: "reschedule",
  });

  const site = (process.env.SITE_URL || "https://zennly.io").replace(/\/$/, "");
  const text = [
    first ? `Hi ${first},` : "Hi there,",
    "",
    `Your booking${studio ? ` at ${studio}` : ""} has been rescheduled.`,
    "",
    beforeLine ? `Was: ${beforeLine} (Booking no. ${was.number}, ${npr(was.price)})` : null,
    `Now: ${nowLine} (Booking no. ${moved.bookingNumber}, ${npr(moved.price.new)}) (Kathmandu time)`,
    ...(visit ? moved.services.map((s) => `${when(s.start).time ?? ""} ${s.name}${s.professional ? ` with ${s.professional}` : ""}`.trim()) : [`With: ${who}`]),
    studio ? `Where: ${studio}` : null,
    "",
    `View my appointments: ${site}/account/appointments`,
    "",
    "Didn't reschedule this? Email info@zennly.io and we'll look into it.",
    "",
    "Zennly - zennly.io",
  ].filter((l): l is string => typeof l === "string");

  return { subject, html, text: text.join("\n") };
}

export async function sendBookingReschedule(args: RescheduleEmailInput & { to: string | null | undefined; /** Customer + idempotency key: one email per move. */ onceKey: string }): Promise<void> {
  const to = str(args.to);
  if (!to) return;
  // The in-memory guard stops a repeat on this instance; Resend's Idempotency-Key stops one after a restart (24h, max 256 chars).
  if (claimSend(args.onceKey)) return;
  try {
    await deliver(to, renderBookingReschedule(args), "booking reschedule", `booking-${args.onceKey}`.slice(0, 256));
  } catch (e) {
    releaseSend(args.onceKey); // a failed send must stay retryable on a replay
    throw e;
  }
}
