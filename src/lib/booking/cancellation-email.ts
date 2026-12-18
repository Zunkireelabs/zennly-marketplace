import "server-only";
import { formatLookupDate, formatLookupTimeRange } from "@/lib/account/studio-lookup";
import { claimSend, deliver, dur, emailHtml, esc, fetchBranchLines, firstNameOf, labelTd, readBooking, releaseSend, rule, str, sub, valueTd } from "./confirmation-email";

/**
 * ZMKT-110: the "your booking is cancelled" email. Same look and rules as confirmation-email.ts: sent after
 * the reply, a failure is only logged, and it never says anything about money back.
 * Built from the rows[] bookX says it cancelled.
 */

export type CancellationInput = {
  profileFirstName?: string | null;
  studioName?: string | null;
  branchName?: string | null;
  branchAddress?: string | null;
  /** bookX's rows[] from the cancel reply. */
  rows: unknown;
};

export function renderBookingCancellation(input: CancellationInput): { subject: string; html: string; text: string } {
  const rows = (Array.isArray(input.rows) ? (input.rows as unknown[]).filter((r) => r && typeof r === "object") : []) as Record<string, unknown>[];
  rows.sort((a, b) => Number(a.row_index) - Number(b.row_index));
  const each = rows.map(readBooking);
  const visit = rows.length > 1;
  // Staff can move one service of a visit to another day: then there is no one date or time range to show.
  const days = [...new Set(rows.map((r) => str(r.date)).filter((d): d is string => !!d))].sort();
  const whole =
    days.length > 1
      ? { ...readBooking({}), date: new Intl.ListFormat("en-GB").format(days.map((d) => formatLookupDate(d)!)) }
      : readBooking(visit ? { date: rows[0].date, start_time: rows[0].start_time, end_time: rows[rows.length - 1].end_time } : rows[0]);
  const service = visit ? `${rows.length} services` : whole.service;
  const number = [...new Set(each.map((r) => r.number).filter(Boolean))].join(", ");
  const first = firstNameOf(input.profileFirstName, null);
  const studio = str(input.studioName);
  const branch = str(input.branchName);
  const address = str(input.branchAddress);

  const subject = service && studio ? `Your booking is cancelled: ${service} at ${studio}` : service ? `Your booking is cancelled: ${service}` : "Your booking is cancelled";
  const preheader = [service, studio && `at ${studio}`, whole.date, whole.time].filter(Boolean).join(", ");

  const place = [studio, branch !== studio && branch].filter(Boolean) as string[];
  const line = (label: string, main: string, small: string, last: boolean) =>
    `<tr><td style="${last ? "" : rule}${labelTd}" valign="top">${esc(label)}</td><td style="${last ? "" : rule}${valueTd}" valign="top">${main}${small ? sub(small) : ""}</td></tr>`;
  const startOf = (r: Record<string, unknown>) => formatLookupTimeRange(str(r.start_time), undefined);
  const withOf = (i: number) => (each[i].therapist ? `with ${each[i].therapist}` : "");

  const items: [string, string, string][] = visit
    ? rows.map((r, i) => [startOf(r) ?? "", each[i].service ?? "Service", [days.length > 1 && each[i].date, withOf(i)].filter(Boolean).join(" · ")])
    : [];
  if (!visit && service) items.push(["Service", service, whole.minutes ? dur(whole.minutes) : ""]);
  if (!visit && whole.therapist) items.push(["With", whole.therapist, ""]);
  if (place.length) items.push(["Where", place.join(" · "), address ?? ""]);
  if (!items.length) items.push(["Status", "Cancelled", ""]);

  const numberLabel = visit ? "Booking nos." : "Booking no.";
  const html = emailHtml({
    preview: `Your booking is cancelled${preheader ? `: ${preheader}` : ""}.`,
    headline: first ? `Your booking is cancelled, ${esc(first)}` : "Your booking is cancelled",
    hello: studio ? `You won&rsquo;t be expected at ${esc(studio)}.` : "You don&rsquo;t need to do anything else.",
    badge: "Booking cancelled",
    service,
    studio,
    date: whole.date,
    time: whole.time,
    rows: items.map(([label, main, small], i) => line(label, esc(main), small, i === items.length - 1)),
    grey: number ? [`${numberLabel} <strong style="font-family:Menlo,Consolas,monospace;color:#1C1C1C">${number.split(", ").map((n) => `<span style="white-space:nowrap">${esc(n)}</span>`).join(", ")}</strong>`] : [],
    cta: "View my appointments",
    didnt: "cancel",
  });

  const site = (process.env.SITE_URL || "https://zennly.io").replace(/\/$/, "");
  const text = [
    first ? `Hi ${first},` : "Hi there,",
    "",
    `Your booking${studio ? ` at ${studio}` : ""} is cancelled.`,
    "",
    (whole.date || whole.time) && `When: ${[whole.date, whole.time].filter(Boolean).join(", ")} (Kathmandu time)`,
    ...items.filter(([label]) => label !== "Where" && label !== "Status").map(([label, main, small]) => (visit ? `${[label, main].filter(Boolean).join(" ")}${small ? `: ${small}` : ""}` : `${label}: ${main}${small ? ` (${small})` : ""}`)),
    place.length ? `Where: ${[...place, address].filter(Boolean).join(", ")}` : null,
    "",
    number ? `${numberLabel} ${number}` : null,
    `View my appointments: ${site}/account/appointments`,
    "",
    "Didn't cancel this? Email info@zennly.io and we'll look into it.",
    "",
    "Zennly - zennly.io",
  ].filter((l): l is string => typeof l === "string");

  return { subject, html, text: text.join("\n") };
}

export async function sendBookingCancellation(
  args: CancellationInput & { to: string | null | undefined; /** Customer + idempotency key: one email per cancel. */ onceKey: string; branchId?: string | null }
): Promise<void> {
  const to = str(args.to);
  if (!to) return;
  // The in-memory guard stops a repeat on this instance; Resend's Idempotency-Key stops one after a restart (24h, max 256 chars).
  const key = `cancel:${args.onceKey}`;
  if (claimSend(key)) return;
  try {
    const lines = args.branchId ? await fetchBranchLines(args.branchId) : null;
    await deliver(to, renderBookingCancellation({ ...args, branchName: str(args.branchName) ?? lines?.name, branchAddress: lines?.address }), "booking cancellation", `booking-cancel/${args.onceKey}`.slice(0, 256));
  } catch (e) {
    releaseSend(key); // a failed send must stay retryable on a replay
    throw e;
  }
}
