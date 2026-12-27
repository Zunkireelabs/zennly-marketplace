import { changeOrCancelText } from "./engine-errors";

/**
 * ZMKT-110 and ZMKT-178: every line about cancelling and rescheduling online. Switches and hours are the studio's
 * own settings in bookX; bookX enforces them, this is only wording. A reschedule cutoff of null/undefined also
 * covers our RESCHEDULE_ENABLED switch being off: the server never passes hours through then.
 */

/** Hours from public_get_online_booking_settings' reply. null = off, missing or unreadable. */
export function readCancelCutoff(settings: unknown): number | null {
  return readCutoff(settings, "customer_cancel");
}

/** The same reply's customer_reschedule (bookX migration 524). The server's switch is the caller's to check. */
export function readRescheduleCutoff(settings: unknown): number | null {
  return readCutoff(settings, "customer_reschedule");
}

function readCutoff(settings: unknown, key: "customer_cancel" | "customer_reschedule"): number | null {
  const c = (settings as Partial<Record<typeof key, { enabled?: unknown; cutoff_hours?: unknown } | null>> | null)?.[key];
  const h = c?.cutoff_hours;
  return c?.enabled === true && typeof h === "number" && Number.isFinite(h) && h >= 0 ? h : null;
}

type Cutoff = number | null | undefined;
const isOn = (h: Cutoff): h is number => h !== null && h !== undefined;

const hoursText = (h: number) => `${h} ${h === 1 ? "hour" : "hours"}`;
const until = (h: number) => (h === 0 ? "until it starts" : `up to ${hoursText(h)} before`);
const canText = (verb: string, h: number) => `You can ${verb} online ${until(h)}.`;

/** What is open online, one sentence per cutoff, one for both when they match. */
function onlineText(cancel: Cutoff, reschedule: Cutoff): string {
  if (isOn(cancel) && cancel === reschedule) return canText("cancel or reschedule", cancel);
  return [isOn(cancel) && canText("cancel", cancel), isOn(reschedule) && canText("reschedule", reschedule)].filter(Boolean).join(" ");
}

/** ZMKT-112: the studio page's one-line rule (booking card, first FAQ answer), before any time is picked. */
export function studioCancelText(cancel: Cutoff, reschedule?: Cutoff): string {
  if (!isOn(cancel)) return isOn(reschedule) ? `${onlineText(null, reschedule)} To cancel, contact the studio.` : changeOrCancelText(null);
  return `${onlineText(cancel, reschedule)}${isOn(reschedule) ? "" : " To change your booking, contact the studio."}`;
}

/** ZMKT-112: the list under "You pay at the studio." in the studio page's Policies, when either switch is on. */
export function studioCancelPolicy(cancel: Cutoff, reschedule?: Cutoff): string[] {
  const rule = (verb: string, h: number, toDo: string) => {
    const online = `${verb} online in Appointments in your account.`;
    return h === 0 ? [`Until it starts: ${online}`] : [`Up to ${hoursText(h)} before: ${online}`, `Less than ${hoursText(h)} before: contact the studio${toDo}.`];
  };
  const both = isOn(cancel) && isOn(reschedule);
  const verbs = both ? "cancel or reschedule" : isOn(cancel) ? "cancel" : "reschedule";
  const together = both ? "cancelled or rescheduled" : isOn(cancel) ? "cancelled" : "rescheduled";
  return [
    ...(both && cancel === reschedule
      ? rule(verbs, cancel, "")
      : [...(isOn(cancel) ? rule("cancel", cancel, both ? " to cancel" : "") : []), ...(isOn(reschedule) ? rule("reschedule", reschedule, both ? " to reschedule" : "") : [])]),
    `Services booked together are ${together} together.`,
    `If you've already paid, contact the studio to ${verbs}.`,
    ...(!isOn(reschedule) ? ["To change your booking, contact the studio."] : !isOn(cancel) ? ["To cancel, contact the studio."] : []),
  ];
}

/** The branch page's "Can I cancel or reschedule?" answer. `contact` is how to reach the branch: "call X on N". */
export function branchCancelAnswer(cancel: Cutoff, reschedule: Cutoff, contact: string): string {
  if (!isOn(cancel) && !isOn(reschedule)) return `To change or cancel, ${contact}.`;
  const rest = !isOn(cancel) ? `To cancel, ${contact}.` : !isOn(reschedule) ? `To change your booking, ${contact}.` : `If you need help, ${contact}.`;
  return `${onlineText(cancel, reschedule)} Sign in to your Zennly account and open Appointments. ${rest}`;
}

/**
 * Confirm, Done and the email once rescheduling is on, for one booked time. null = rescheduling off, or no readable
 * date and time: the caller keeps its cancel-only words.
 */
export function moveNote(cancel: Cutoff, reschedule: Cutoff, date: string | null | undefined, time: string | null | undefined, phone?: string | null, now = Date.now()): string | null {
  const move = cancelDeadline(reschedule, date, time, now);
  if (!move || !isOn(reschedule)) return null;
  const stop = cancelDeadline(cancel, date, time, now);
  const studio = phone ? `contact the studio on ${phone}` : "contact the studio";
  if (move.open) {
    if (stop?.open) return onlineText(cancel, reschedule);
    return `${stop ? "This booking can't be cancelled online. " : ""}${onlineText(null, reschedule)} To cancel, ${studio}.`;
  }
  if (stop?.open) return `${stop.text} To change it, ${studio}.`;
  return `This booking can't be ${stop ? "cancelled or rescheduled" : "rescheduled"} online. To change or cancel, ${studio}.`;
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
    text: canText("cancel", cutoffHours),
  };
}

/** The line on Confirm and Done. Without a deadline to show it is today's text, unchanged. */
export function cancelLine(
  cutoffHours: number | null | undefined,
  date: string | null | undefined,
  time: string | null | undefined,
  phone: string | null | undefined,
  now = Date.now(),
  rescheduleHours?: number | null
): string {
  const moved = moveNote(cutoffHours, rescheduleHours, date, time, phone, now);
  if (moved) return moved;
  const d = cancelDeadline(cutoffHours, date, time, now);
  if (!d) return changeOrCancelText(phone);
  const studio = phone ? `contact the studio on ${phone}` : "contact the studio";
  return `${d.text} To ${d.open ? "change it" : "change or cancel"}, ${studio}.`;
}
