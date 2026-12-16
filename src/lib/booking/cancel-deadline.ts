import { changeOrCancelText } from "./engine-errors";

/**
 * ZMKT-110: what the booking screens and the "You're booked" email say about cancelling online.
 * The cutoff is the studio's own setting in bookX; bookX enforces it, this is only wording.
 */

/** Hours from public_get_online_booking_settings' reply. null = off, missing or unreadable. */
export function readCancelCutoff(settings: unknown): number | null {
  const c = (settings as { customer_cancel?: { enabled?: unknown; cutoff_hours?: unknown } | null } | null)?.customer_cancel;
  const h = c?.cutoff_hours;
  return c?.enabled === true && typeof h === "number" && Number.isFinite(h) && h >= 0 ? h : null;
}

/** null = nothing to say (switch off, or no readable date and time). Exactly at the deadline is still allowed. */
export function cancelDeadline(
  cutoffHours: number | null | undefined,
  /** YYYY-MM-DD and HH:MM[:SS], the studio's Kathmandu wall clock. */
  date: string | null | undefined,
  time: string | null | undefined,
  now = Date.now()
): { open: boolean; text: string } | null {
  if (cutoffHours === null || cutoffHours === undefined || !date || !time || !/^\d{2}:\d{2}/.test(time)) return null;
  const start = Date.parse(`${date}T${time.slice(0, 5)}:00+05:45`);
  if (Number.isNaN(start)) return null;
  if (now > start - cutoffHours * 3_600_000) return { open: false, text: "This booking can't be cancelled online." };
  return {
    open: true,
    text: cutoffHours === 0 ? "You can cancel online until it starts." : `You can cancel online up to ${cutoffHours} ${cutoffHours === 1 ? "hour" : "hours"} before.`,
  };
}

/** The line on Confirm and Done. Without a deadline to show it is today's text, unchanged. */
export function cancelLine(
  cutoffHours: number | null | undefined,
  date: string | null | undefined,
  time: string | null | undefined,
  phone: string | null | undefined,
  now = Date.now()
): string {
  const d = cancelDeadline(cutoffHours, date, time, now);
  if (!d) return changeOrCancelText(phone);
  const studio = phone ? `contact the studio on ${phone}` : "contact the studio";
  return `${d.text} To ${d.open ? "change it" : "change or cancel"}, ${studio}.`;
}
