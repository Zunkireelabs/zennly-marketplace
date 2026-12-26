import "server-only";
import { formatLookupDate, formatLookupTimeRange } from "@/lib/account/studio-lookup";
import { branchDirectionsUrl } from "@/lib/directions";
import { cancelDeadline, moveNote, readCancelCutoff, readRescheduleCutoff } from "./cancel-deadline";

/**
 * ZMKT-66: the "you're booked" email. Customer only, sent from Zennly, same look as
 * src/lib/otp-email.ts (tables + inline styles, built mobile-first for 360px).
 *
 * Contract with the booking route: this must never be able to hurt the booking. The route calls it
 * after the booking exists and swallows any rejection. No retry, no queue. Without RESEND_API_KEY it
 * only logs (the documented dev behaviour, same as otp-email.ts).
 *
 * ZMKT-87: a visit (several services) is one email that lists every service and the total.
 * Never says "paid": the price is only the small grey line, and the studio is paid at the studio.
 * Every bookX field is optional here — the live response shape is still needs-verification.
 */

const FROM = process.env.OTP_FROM || "Zennly <noreply@zennly.io>";
const SITE_URL = (process.env.SITE_URL || "https://zennly.io").replace(/\/$/, "");
const LOGO_WHITE_URL = `${SITE_URL}/businesses/assets/images/email-logo-white.png`;
const SEND_TIMEOUT_MS = 4000;
const BRANCH_TIMEOUT_MS = 3000;
const ENGINE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ConfirmationInput = {
  to: string | null | undefined;
  /** Profile.firstName, if the customer has one. */
  profileFirstName?: string | null;
  /** The booking form's name, used only for its first word when there is no profile first name. */
  formName?: string | null;
  studioName?: string | null;
  branchName?: string | null;
  branchAddress?: string | null;
  /** ZMKT-141: the branch's Map link in bookX (branches.maps_url). Only an http(s) one is used. */
  branchMapsUrl?: string | null;
  /** bookX's `booking` object from the success response, or a visit's {total, rows}. */
  booking: unknown;
  /** ZMKT-87: professional id → name, for a visit's named rows. bookX sends ids only there. */
  staffNames?: Record<string, string>;
  /** ZMKT-110: the studio's online-cancel cutoff. null or absent = say nothing about cancelling. */
  cancelCutoffHours?: number | null;
  /** ZMKT-178: null when the studio has it off or RESCHEDULE_ENABLED is off. */
  rescheduleCutoffHours?: number | null;
};

export type Read = {
  number?: string;
  service?: string;
  therapist?: string;
  date?: string;
  time?: string;
  /** As bookX sent them, for the cancel deadline. */
  startDate?: string;
  startTime?: string;
  minutes?: number;
  amount?: number;
};

export const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function minutesOf(hhmm: string | undefined): number | undefined {
  const m = hhmm ? /^(\d{2}):(\d{2})/.exec(hhmm) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

export function readBooking(raw: unknown): Read {
  const b = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const start = str(b.start_time);
  const end = str(b.end_time);
  const s = minutesOf(start);
  const e = minutesOf(end);
  const minutes = s !== undefined && e !== undefined && e > s ? e - s : undefined;
  const amountRaw = typeof b.final_amount === "number" ? b.final_amount : typeof b.final_amount === "string" ? Number(b.final_amount) : NaN;
  return {
    number: str(b.booking_number) ?? (typeof b.booking_number === "number" ? String(b.booking_number) : undefined),
    service: str(b.service_name_snapshot),
    therapist: str(b.therapist_name_snapshot),
    date: formatLookupDate(b.date),
    time: formatLookupTimeRange(start, end),
    startDate: str(b.date),
    startTime: start,
    minutes,
    // 0 or a non-number is left out rather than shown as "NPR 0", which could read as a mistake.
    amount: Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : undefined,
  };
}

type Line = { time?: string; service?: string; therapistId?: string; amount?: number };

/** A visit's rows in order; null for a single booking. */
function readVisit(raw: unknown): { lines: Line[]; read: Read } | null {
  const v = raw && typeof raw === "object" ? (raw as { rows?: unknown; total?: unknown }) : {};
  if (!Array.isArray(v.rows) || v.rows.length === 0) return null;
  const rows = (v.rows as Record<string, unknown>[]).slice().sort((a, b) => Number(a.row_index) - Number(b.row_index));
  const lines = rows.map((r) => {
    const one = readBooking(r);
    return { time: formatLookupTimeRange(str(r.start_time), undefined), service: one.service, therapistId: str(r.therapist_id), amount: one.amount };
  });
  const whole = readBooking({
    date: rows[0].date,
    start_time: rows[0].start_time,
    end_time: rows[rows.length - 1].end_time,
    final_amount: v.total,
  });
  const numbers = [...new Set(rows.map((r) => readBooking(r).number).filter(Boolean))].join(", ");
  return { lines, read: { ...whole, number: numbers || undefined, service: `${rows.length} services` } };
}

export const npr = (n: number) => `NPR ${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function firstNameOf(profileFirstName: string | null | undefined, formName: string | null | undefined): string {
  const pick = str(profileFirstName) ?? str(formName)?.split(/\s+/)[0] ?? "";
  return pick;
}

export const dur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);

export const labelTd = "padding:12px 0;font-size:13px;color:#8a8d85;width:76px";
export const valueTd = "padding:12px 0;font-size:15px;line-height:1.35;font-weight:600;color:#1C1C1C";
export const rule = "border-bottom:1px solid #E8DFCC;";
// Gmail drops the `background` shorthand and force-inverts in dark mode, so every colour is set several
// ways: bgcolor attribute (set at each call site), background-color + background, and a gradient image.
const bg = (hex: string) => `background-color:${hex};background:${hex};background-image:linear-gradient(${hex},${hex});`;
export const sub = (t: string) => `<br><span style="font-weight:400;font-size:13px;color:#6A6E65">${esc(t)}</span>`;

export function renderBookingConfirmation(input: Omit<ConfirmationInput, "to">): { subject: string; html: string; text: string } {
  const visit = readVisit(input.booking);
  const r = visit ? visit.read : readBooking(input.booking);
  const first = firstNameOf(input.profileFirstName, input.formName);
  const studio = str(input.studioName);
  const branch = str(input.branchName);
  const address = str(input.branchAddress);
  const service = r.service;

  const headline = first ? `You&rsquo;re booked, ${esc(first)}` : "You&rsquo;re booked";
  const hello = studio ? `${esc(studio)} is expecting you.` : "Your appointment is confirmed.";
  const subject = service && studio ? `You're booked: ${service} at ${studio}` : service ? `You're booked: ${service}` : "Your booking is confirmed";
  const preheader = [service, studio && `at ${studio}`, r.date, r.time].filter(Boolean).join(", ");

  // "With": a named professional, or the any-professional wording when bookX sent none.
  const withMain = r.therapist ? esc(r.therapist) : "Any professional";
  const withSub = r.therapist ? "" : sub("The studio will assign one");

  const whereText = studio ? (branch && branch !== studio ? `${esc(studio)} &middot; ${esc(branch)}` : esc(studio)) : branch ? esc(branch) : "";
  // ZMKT-141: Gmail turns a bare address into a road link, so the real pin goes in a "Get directions" link.
  const directions = whereText && (address || str(input.branchMapsUrl)) ? branchDirectionsUrl(studio ?? branch ?? "", address ?? "", input.branchMapsUrl) : null;
  // ZMKT-145: with a pin, the name and address are links to it too, styled as plain text, so Gmail has nothing left
  // to auto-link to a road search. Colours are explicit (same as the cell/sub text) because some clients ignore inherit.
  const plain = (color: string) => `style="color:${color};text-decoration:none"`;
  const whereMain = directions ? `<a href="${esc(directions)}" ${plain("#1C1C1C")}>${whereText}</a>` : whereText;
  const whereSub =
    (address ? (directions ? `<br><span style="font-weight:400;font-size:13px;color:#6A6E65"><a href="${esc(directions)}" ${plain("#6A6E65")}>${esc(address)}</a></span>` : sub(address)) : "") +
    (directions ? `<br><a href="${esc(directions)}" style="font-weight:700;font-size:13px;color:#3F6839;text-decoration:none">Get directions &rarr;</a>` : "");

  // A visit: who does each service. An id with no name (the lookup failed) still says it was their choice.
  const who = (l: Line) => (l.therapistId ? `with ${input.staffNames?.[l.therapistId] ?? "your chosen professional"}` : "The studio will assign someone");
  const detail = (l: Line) => [who(l), l.amount !== undefined && npr(l.amount)].filter(Boolean).join(" · ");

  const rows: string[] = [];
  if (visit) {
    for (const l of visit.lines) {
      rows.push(`<tr><td style="${rule}${labelTd}" valign="top">${esc(l.time ?? "")}</td><td style="${rule}${valueTd}" valign="top">${esc(l.service ?? "Service")}${sub(detail(l))}</td></tr>`);
    }
    if (r.amount !== undefined) rows.push(`<tr><td style="${whereMain ? rule : ""}${labelTd}" valign="top">Total</td><td style="${whereMain ? rule : ""}${valueTd}" valign="top">${npr(r.amount)}</td></tr>`);
  } else {
    if (service) rows.push(`<tr><td style="${rule}${labelTd}" valign="top">Service</td><td style="${rule}${valueTd}" valign="top">${esc(service)}${r.minutes ? sub(dur(r.minutes)) : ""}</td></tr>`);
    rows.push(`<tr><td style="${whereMain ? rule : ""}${labelTd}" valign="top">With</td><td style="${whereMain ? rule : ""}${valueTd}" valign="top">${withMain}${withSub}</td></tr>`);
  }
  if (whereMain) rows.push(`<tr><td style="${labelTd}" valign="top">Where</td><td style="${valueTd}" valign="top">${whereMain}${whereSub}</td></tr>`);

  const grey = [
    r.number && `${visit ? "Booking nos." : "Booking no."} <strong style="font-family:Menlo,Consolas,monospace;color:#1C1C1C">${esc(r.number)}</strong>`,
    r.minutes && dur(r.minutes),
    !visit && r.amount !== undefined && npr(r.amount),
  ].filter(Boolean) as string[];

  const note = cancelDeadline(input.cancelCutoffHours, r.startDate, r.startTime);
  const noteText =
    moveNote(input.cancelCutoffHours, input.rescheduleCutoffHours, r.startDate, r.startTime) ??
    (note && (note.open ? note.text : `${note.text} To cancel, contact the studio.`));

  const html = emailHtml({
    preview: `You're booked${preheader ? `: ${preheader}` : ""}.`,
    headline,
    hello,
    badge: "&#10003; Booking confirmed",
    service,
    studio,
    date: r.date,
    time: r.time,
    rows,
    grey,
    note: noteText,
    cta: "View my appointment",
    didnt: "book",
  });

  const lines = [
    first ? `Hi ${first},` : "Hi there,",
    "",
    `You're booked${studio ? ` at ${studio}` : ""}.`,
    "",
    !visit && service && `Service: ${service}${r.minutes ? ` (${dur(r.minutes)})` : ""}`,
    (r.date || r.time) && `When: ${[r.date, r.time].filter(Boolean).join(", ")} (Kathmandu time)`,
    !visit && `With: ${r.therapist ?? "Any professional (the studio will assign one)"}`,
    ...(visit ? visit.lines.map((l) => `${[l.time, l.service ?? "Service"].filter(Boolean).join(" ")}: ${detail(l)}`) : []),
    visit && r.amount !== undefined && `Total: ${npr(r.amount)}`,
    whereMain && `Where: ${[studio, branch && branch !== studio ? branch : undefined, address].filter(Boolean).join(", ")}`,
    directions && `Get directions: ${directions}`,
    "",
    grey.length ? [r.number && `${visit ? "Booking nos." : "Booking no."} ${r.number}`, !visit && r.amount !== undefined && npr(r.amount)].filter(Boolean).join(" · ") : "",
    noteText,
    `View my appointment: ${SITE_URL}/account/appointments`,
    "",
    "Didn't book this? Email info@zennly.io and we'll look into it.",
    "",
    "Zennly - zennly.io",
  ].filter((l): l is string => typeof l === "string");

  return { subject, html, text: lines.join("\n") };
}

/** The look both booking emails share (ZMKT-110: the cancellation email is the second). `headline`, `hello`, `badge`, `rows` and `grey` are HTML; the rest is escaped here. */
export function emailHtml(p: {
  preview: string;
  headline: string;
  hello: string;
  badge: string;
  service?: string;
  studio?: string;
  date?: string;
  time?: string;
  rows: string[];
  grey: string[];
  note?: string | null;
  cta: string;
  /** "Didn’t <book> this?" */
  didnt: string;
}): string {
  const { service, studio } = p;
  const when = p.date || p.time
    ? `<tr><td style="padding:18px 16px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F7F2E8" style="${bg("#F7F2E8")}border-radius:20px;overflow:hidden"><tr><td align="center" bgcolor="#F7F2E8" style="${bg("#F7F2E8")}border-radius:20px;padding:22px 14px">
  <p style="margin:0 0 6px;font-size:12px;letter-spacing:1.4px;font-weight:700;text-transform:uppercase;color:#3F6839">When</p>
  ${p.date ? `<p style="margin:0;font-family:'Instrument Serif',Georgia,serif;font-size:28px;line-height:1.2;color:#1C1C1C">${esc(p.date)}</p>` : ""}
  ${p.time ? `<p style="margin:4px 0 0;font-size:20px;font-weight:700;color:#1C1C1C">${esc(p.time)}</p>` : ""}
  <p style="margin:6px 0 0;font-size:12px;color:#6A6E65">Kathmandu time (NPT)</p>
 </td></tr></table></td></tr>`
    : "";

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light"><style>:root{color-scheme:light only;supported-color-schemes:light}</style></head>
<body bgcolor="#F0E6D3" style="margin:0;${bg("#F0E6D3")}font-family:'Helvetica Neue',Helvetica,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(p.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F0E6D3" style="${bg("#F0E6D3")}"><tr><td align="center" bgcolor="#F0E6D3" style="${bg("#F0E6D3")}padding:20px 10px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" bgcolor="#FFFFFF" style="max-width:560px;width:100%;${bg("#FFFFFF")}border-radius:28px;overflow:hidden">
 <tr><td align="center" bgcolor="#2F5229" style="${bg("#2F5229")}border-radius:28px 28px 0 0;padding:32px 20px 36px">
  <img src="${LOGO_WHITE_URL}" alt="Zennly" width="120" style="display:block;width:120px;height:auto;margin:0 auto 24px;color:#FFFFFF;font-family:Georgia,serif;font-size:30px">
  <h1 style="margin:0 0 8px;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-weight:400;font-size:34px;line-height:1.15;color:#FFFFFF">${p.headline}</h1>
  <p style="margin:0;font-size:15px;line-height:1.5;color:#CFE3CB">${p.hello}</p>
 </td></tr>
 <tr><td bgcolor="#FFFFFF" style="${bg("#FFFFFF")}padding:28px 22px 0;text-align:center" align="center">
  <span style="display:inline-block;padding:6px 14px;border-radius:999px;${bg("#DCEBDC")}font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#3F6839;font-weight:700">${p.badge}</span>
  ${service ? `<h2 style="margin:14px 0 6px;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-weight:400;font-size:32px;line-height:1.15;color:#1C1C1C">${esc(service)}</h2>` : ""}
  ${studio ? `<p style="margin:${service ? "0" : "14px 0 0"};font-size:15px;line-height:1.5;color:#6A6E65">${service ? "at " : ""}<strong style="color:#1C1C1C">${esc(studio)}</strong></p>` : ""}
 </td></tr>
 ${when}
 <tr><td style="padding:12px 16px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#F7F2E8" style="${bg("#F7F2E8")}border-radius:20px;overflow:hidden"><tr><td bgcolor="#F7F2E8" style="${bg("#F7F2E8")}border-radius:20px;padding:4px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  ${p.rows.join("\n  ")}
 </table></td></tr></table></td></tr>
 ${p.grey.length ? `<tr><td align="center" style="padding:14px 22px 0;font-size:13px;color:#8a8d85;text-align:center">${p.grey.join(" &middot; ")}</td></tr>` : ""}${p.note ? `\n <tr><td align="center" style="padding:12px 26px 0;font-size:13px;line-height:1.5;color:#6A6E65;text-align:center">${esc(p.note)}</td></tr>` : ""}
 <tr><td align="center" style="padding:24px 20px 6px"><table role="presentation" cellpadding="0" cellspacing="0" width="300" align="center" style="width:100%;max-width:300px;margin:0 auto"><tr><td align="center" bgcolor="#1C1C1C" style="${bg("#1C1C1C")}border-radius:999px"><a href="${SITE_URL}/account/appointments" style="display:block;${bg("#1C1C1C")}color:#FFFFFF;text-decoration:none;font-size:17px;font-weight:600;padding:18px 20px;border-radius:999px">${p.cta} &rarr;</a></td></tr></table></td></tr>
 <tr><td style="padding:22px 24px 28px;text-align:center;font-size:13px;line-height:1.6;color:#8a8d85">Didn&rsquo;t ${p.didnt} this? Email <a href="mailto:info@zennly.io" style="color:#3F6839;font-weight:700;text-decoration:none">info@zennly.io</a> and we&rsquo;ll look into it.</td></tr>
 <tr><td style="border-top:1px solid #EFE7D8;padding:20px 24px;text-align:center;font-size:12px;line-height:1.7;color:#6A6E65">Zennly &middot; Book spas, salons &amp; studios<br><a href="https://zennly.io" style="color:#3F6839;text-decoration:none;font-weight:700">zennly.io</a> &middot; <a href="mailto:info@zennly.io" style="color:#3F6839;text-decoration:none;font-weight:700">info@zennly.io</a></td></tr>
</table></td></tr></table></body></html>`;
}

/**
 * One plain read of the branch's name and address from bookX's anon-readable branches table (the
 * same grant the browser flow uses). Deliberately does NOT import src/lib/booking/engine-*.ts: those
 * are "use client". Any failure returns null and the email simply leaves the branch lines out.
 */
export async function fetchBranchLines(branchId: string): Promise<{ name: string | null; address: string | null; mapsUrl: string | null } | null> {
  const url = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_URL;
  const key = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY;
  if (!url || !key || !ENGINE_ID.test(branchId)) return null;
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/branches?id=eq.${branchId}&select=name,address,maps_url`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(BRANCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const rows: unknown = await res.json();
    const row = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
    if (!row) return null;
    return { name: str(row.name) ?? null, address: str(row.address) ?? null, mapsUrl: str(row.maps_url) ?? null };
  } catch {
    return null;
  }
}

/**
 * Double-send guard, keyed on the booking request's clientRequestId. HONEST LIMIT: this is plain
 * process memory. It stops a repeat that lands on the same warm server instance (a customer
 * double-tapping, a client retry) but NOT one that reaches a different instance, or one after a
 * restart. bookX replays a same-key request as an ordinary success with the same booking and gives
 * us no "this is a replay" flag, so memory is the only guard. A guard that always holds needs a
 * table (a migration) and was deliberately not built.
 */
const SENT_MAX = 500;
const sent = new Set<string>();
/**
 * Claim, then release if the send fails (ZMKT-133). The claim is synchronous, so a second call while the first is in
 * flight returns at once; releasing on failure keeps a failed send retryable. true = already taken.
 */
export function claimSend(id: string): boolean {
  if (sent.has(id)) return true;
  sent.add(id);
  if (sent.size > SENT_MAX) sent.delete(sent.values().next().value as string);
  return false;
}
export const releaseSend = (id: string): void => void sent.delete(id);

/** The studio's online cancel and reschedule cutoffs, from the same anon read the booking pages use. null on any failure. */
export async function fetchOnlineCutoffs(orgSlug: string): Promise<{ cancelCutoffHours: number | null; rescheduleCutoffHours: number | null } | null> {
  const url = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_URL;
  const key = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY;
  if (!url || !key) return null;
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/public_get_online_booking_settings`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_org_slug: orgSlug }),
      signal: AbortSignal.timeout(BRANCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const settings: unknown = await res.json();
    const rescheduleCutoffHours = process.env.RESCHEDULE_ENABLED === "on" ? readRescheduleCutoff(settings) : null;
    return { cancelCutoffHours: readCancelCutoff(settings), rescheduleCutoffHours };
  } catch {
    return null;
  }
}

/** Names for a visit's chosen professionals, from the same anon read the booking pages use. {} on any failure. */
export async function fetchStaffNames(orgSlug: string, branchId: string): Promise<Record<string, string>> {
  const url = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_URL;
  const key = process.env.NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY;
  if (!url || !key || !ENGINE_ID.test(branchId)) return {};
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/rpc/public_get_bookable_therapists`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_org_slug: orgSlug, p_branch_id: branchId, p_service_ids: null, p_for_group_booking: false }),
      signal: AbortSignal.timeout(BRANCH_TIMEOUT_MS),
    });
    if (!res.ok) return {};
    const rows: unknown = await res.json();
    if (!Array.isArray(rows)) return {};
    return Object.fromEntries((rows as Record<string, unknown>[]).flatMap((t) => (str(t.name) ? [[String(t.id), str(t.name)!]] : [])));
  } catch {
    return {};
  }
}

export type SendArgs = ConfirmationInput & { clientRequestId: string; branchId?: string; orgSlug?: string };

export async function sendBookingConfirmation(args: SendArgs): Promise<void> {
  const to = str(args.to);
  if (!to) return;
  if (claimSend(args.clientRequestId)) return;
  try {
    const cutoffs = args.orgSlug ? fetchOnlineCutoffs(args.orgSlug) : null; // alongside the reads below
    let { branchName, branchAddress, branchMapsUrl } = args;
    if (args.branchId && !branchName && !branchAddress) {
      const lines = await fetchBranchLines(args.branchId);
      branchName = lines?.name ?? null;
      branchAddress = lines?.address ?? null;
      branchMapsUrl = lines?.mapsUrl ?? null;
    }
    const named = readVisit(args.booking)?.lines.some((l) => l.therapistId);
    const staffNames = named && args.orgSlug && args.branchId ? await fetchStaffNames(args.orgSlug, args.branchId) : args.staffNames;
    const message = renderBookingConfirmation({ ...args, branchName, branchAddress, branchMapsUrl, staffNames, ...(await cutoffs) });
    await deliver(to, message, "booking confirmation", `booking-confirm/${args.clientRequestId}`.slice(0, 256));
  } catch (e) {
    releaseSend(args.clientRequestId); // a failed send must stay retryable on a replay
    throw e;
  }
}

export async function deliver(to: string, { subject, html, text }: { subject: string; html: string; text: string }, what: string, idempotencyKey?: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY || "";
  if (!apiKey) {
    console.log(`[dev] ${what} not sent (no RESEND_API_KEY): "${subject}"`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...(idempotencyKey && { "Idempotency-Key": idempotencyKey }) },
    body: JSON.stringify({ from: FROM, to: [to], subject, text, html }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`resend ${res.status}: ${detail.slice(0, 300)}`);
  }
}
