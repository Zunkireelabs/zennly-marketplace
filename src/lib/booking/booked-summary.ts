import { minutesToTime12, timeToMinutes } from "./engine-availability";

/**
 * What the success screen shows, read from book-spa's response (booking.date, start_time,
 * service_name_snapshot, final_amount, booking_number) and NEVER from the form. Reason: after a
 * lost reply, a retry with the same request id replays the ORIGINAL booking, so if the customer
 * had changed the time in between, the form would show a time they were not booked for.
 * A field book-spa didn't send is null and simply isn't shown. We never fill it from the form.
 */
export type BookedSummary = {
  number: string | null;
  date: string | null; // YYYY-MM-DD
  startTime: string | null; // HH:MM[:SS]
  serviceName: string | null;
  amount: number | null; // NPR
  /** "Any professional" or the person's name, as chosen. Not from bookX's reply; absent when the studio has no choice. */
  withLabel?: string | null;
  /** ZMKT-87: an "Any" row on a staff-priced service was booked. Ours, not from the reply. */
  priceMayChange?: boolean;
  /** ZMKT-87: a visit's services in order. Absent for a single booking. */
  lines?: BookedLine[];
  /** ZMKT-87: when the last service ends. */
  endTime?: string | null;
};

export type BookedLine = {
  serviceName: string | null;
  startTime: string | null;
  minutes: number | null;
  amount: number | null;
  /** null = the studio assigns. */
  therapistId: string | null;
  /** The person's name, filled in by the page from the list it chose from. */
  who?: string | null;
};

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

const money = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const isoDate = (v: unknown): string | null => {
  const d = text(v);
  return d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : null;
};
const clock = (v: unknown): string | null => {
  const t = text(v);
  return t && /^\d{2}:\d{2}/.test(t) ? t : null;
};

export function readBookedSummary(booking: unknown): BookedSummary {
  const b = (booking && typeof booking === "object" ? booking : {}) as Record<string, unknown>;
  if (Array.isArray(b.rows) && b.rows.length > 0) return readVisit(b.rows as Record<string, unknown>[], b.total);
  return {
    number: text(b.booking_number),
    date: isoDate(b.date),
    startTime: clock(b.start_time),
    serviceName: text(b.service_name_snapshot),
    amount: money(b.final_amount),
  };
}

/** ZMKT-87 (B7): marketplace-create-visit's reply. */
function readVisit(raw: Record<string, unknown>[], total: unknown): BookedSummary {
  const rows = raw.slice().sort((a, b) => Number(a.row_index) - Number(b.row_index));
  const lines = rows.map((r): BookedLine => {
    const start = clock(r.start_time);
    const end = clock(r.end_time);
    return {
      serviceName: text(r.service_name_snapshot),
      startTime: start,
      minutes: start && end ? timeToMinutes(end) - timeToMinutes(start) : null,
      amount: money(r.final_amount),
      therapistId: text(r.therapist_id),
    };
  });
  return {
    number: [...new Set(rows.map((r) => text(r.booking_number)).filter(Boolean))].join(", ") || null,
    date: isoDate(rows[0].date),
    startTime: lines[0].startTime,
    endTime: clock(rows[rows.length - 1].end_time),
    serviceName: null,
    amount: money(total),
    lines,
  };
}

/** "Mon, 24 Nov · 10:00 AM" from the response's own date and time; null parts are left out. */
export function bookedWhen(summary: BookedSummary, dateLabel: (iso: string) => string): string | null {
  const parts = [
    summary.date ? dateLabel(summary.date) : null,
    summary.startTime ? minutesToTime12(timeToMinutes(summary.startTime)) : null,
  ].filter((p): p is string => Boolean(p));
  return parts.length ? parts.join(" · ") : null;
}
