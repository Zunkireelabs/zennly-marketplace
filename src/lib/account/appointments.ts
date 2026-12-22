import { formatLookupDate, formatLookupTimeRange, type LookupRow } from "./studio-lookup";

/** One card on the Appointments page: every row booked together (same visit_id at the same studio). */
export type Visit = {
  key: string;
  slug: string;
  /** Time order. */
  rows: LookupRow[];
  /** The rows a cancel would touch: everything not already cancelled. */
  active: LookupRow[];
};

const text = (v: unknown) => (typeof v === "string" ? v : "");
const statusOf = (row: LookupRow) => text(row.status).trim().toLowerCase().replace(/[_-]+/g, " ");
const isCancelled = (row: LookupRow) => statusOf(row) === "cancelled" || statusOf(row) === "canceled";
const startOf = (row: LookupRow) => `${text(row.date)} ${text(row.start_time)}`;

/** "YYYY-MM-DD HH:MM:SS" on the studio's clock (UTC+5:45, no DST), so it compares as text with a row's date and time. */
export function kathmanduNow(now: Date): string {
  return new Date(now.getTime() + 345 * 60_000).toISOString().slice(0, 19).replace("T", " ");
}

function isUpcoming(row: LookupRow, now: string): boolean {
  if (isCancelled(row) || ["completed", "no show"].includes(statusOf(row))) return false;
  const date = text(row.date);
  if (!date) return true; // "date to be confirmed"
  return `${date} ${text(row.end_time) || text(row.start_time) || "23:59:59"}` > now;
}

/** Upcoming soonest first, Past newest first. A visit is upcoming while any of its services is. */
export function splitAppointments(
  studios: { slug: string; bookings: LookupRow[] }[],
  now: Date
): { upcoming: Visit[]; past: Visit[] } {
  const visits = new Map<string, Visit>();
  for (const { slug, bookings } of studios) {
    for (const row of bookings) {
      const id = text(row.visit_id) || text(row.booking_number) || `#${visits.size}`;
      const key = `${slug}:${id}`;
      const visit = visits.get(key) ?? { key, slug, rows: [], active: [] };
      visit.rows.push(row);
      visits.set(key, visit);
    }
  }

  const clock = kathmanduNow(now);
  const upcoming: Visit[] = [];
  const past: Visit[] = [];
  for (const visit of visits.values()) {
    visit.rows.sort((a, b) => startOf(a).localeCompare(startOf(b)));
    visit.active = visit.rows.filter((r) => !isCancelled(r));
    (visit.active.some((r) => isUpcoming(r, clock)) ? upcoming : past).push(visit);
  }
  const start = (v: Visit) => startOf(v.active[0] ?? v.rows[0]);
  upcoming.sort((a, b) => start(a).localeCompare(start(b)));
  past.sort((a, b) => start(b).localeCompare(start(a)));
  return { upcoming, past };
}

export type SelfService = {
  canCancel: boolean;
  reason: string | null;
  /** Hours before the visit that online cancelling closes. null when bookX sent no deadline. */
  cutoffHours: number | null;
  phone: string | null;
  branchId: string | null;
};

/** bookX's answer for a visit, or null when it sent none (bookX not deployed yet: the page stays as it was). */
export function selfServiceOf(visit: Visit): SelfService | null {
  const row = visit.active.find((r) => r.self_service && typeof r.self_service === "object");
  if (!row) return null;
  const s = row.self_service as LookupRow;
  const branch = (row.branch && typeof row.branch === "object" ? row.branch : {}) as LookupRow;
  // The lookup sends the deadline, not the hours: the hours are the gap back from the visit's start.
  const first = visit.active[0];
  const gap = (Date.parse(`${text(first.date)}T${text(first.start_time)}+05:45`) - Date.parse(text(s.cancel_deadline))) / 3_600_000;
  return {
    canCancel: s.can_cancel === true,
    reason: text(s.reason) || null,
    // Said out loud only when it is plausibly the studio's setting: a whole number of hours, up to 30 days.
    cutoffHours: Number.isInteger(gap) && gap >= 1 && gap <= 720 ? gap : null,
    phone: text(branch.phone) || null,
    branchId: text(branch.id) || null,
  };
}

/** Why this can't be cancelled online, in one plain line. Takes a lookup reason or a cancel refusal code. */
export function reasonLine(code: string | null, cutoffHours: number | null): string {
  switch (code) {
    case "TOO_LATE":
      return cutoffHours
        ? `Online cancelling closes ${cutoffHours} ${cutoffHours === 1 ? "hour" : "hours"} before the appointment.`
        : "It’s too close to the appointment to cancel online.";
    case "PAID":
      return "This booking has a payment on it, so the studio has to cancel it for you.";
    case "STARTED":
      return "This visit has already started, so it can’t be cancelled online.";
    case "LOCKED":
      return "The studio has closed its books for this day, so it can’t be cancelled online.";
    case "NOT_MARKETPLACE":
      return "This booking isn’t set up for cancelling online.";
    case "SELF_SERVICE_OFF":
      return "This studio doesn’t take cancellations online.";
    case "SERVER_MISCONFIGURED":
      return "Cancelling online is temporarily unavailable.";
    case "NOT_UPCOMING":
      return "There’s nothing left to cancel here. It may already be cancelled, or the time has passed.";
    default:
      return "This booking can’t be cancelled online.";
  }
}

/** One line for a booking that cancel and reschedule both refuse as PAID (ZMKT-128). */
export const PAID_BOTH_LINE = "This booking has a payment on it, so the studio has to cancel or move it for you.";

export type Reschedule = {
  /** The booking the reschedule page is opened for: the first live service that carries bookX's answer. */
  bookingNumber: string;
  canReschedule: boolean;
  reason: string | null;
  /** ISO time online rescheduling closes for this visit. null when bookX sent none. */
  deadline: string | null;
};

/** bookX's reschedule answer for a visit (ZMKT-123), or null when it sent none (bookX without migration 524: the card stays as it was). */
export function rescheduleOf(visit: Visit): Reschedule | null {
  const row = visit.active.find((r) => r.reschedule && typeof r.reschedule === "object");
  if (!row) return null;
  const r = row.reschedule as LookupRow;
  return { bookingNumber: text(row.booking_number), canReschedule: r.can_reschedule === true, reason: text(r.reason) || null, deadline: text(r.deadline) || null };
}

/** "YYYY-MM-DD" and "HH:MM" of an ISO instant on the studio's clock, or null when it isn't a date. */
function kathmanduParts(iso: string | null): { date: string; time: string } | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  const [date, time] = kathmanduNow(new Date(iso)).split(" ");
  return { date, time };
}

/** Why this can't be rescheduled online, in one plain line. Takes a lookup reason. */
export function rescheduleReasonLine(code: string | null, deadline: string | null): string {
  switch (code) {
    case "TOO_LATE": {
      const at = kathmanduParts(deadline);
      return at
        ? `Online rescheduling closed on ${formatLookupDate(at.date)} at ${formatLookupTimeRange(at.time)}.`
        : "It’s too close to the appointment to reschedule online.";
    }
    case "PAID":
      return "This booking has a payment on it, so the studio has to move it for you.";
    case "STARTED":
      return "This visit has already started, so it can’t be rescheduled online.";
    case "LOCKED":
      return "The studio has closed its books for this day, so it can’t be rescheduled online.";
    case "NOT_MARKETPLACE":
      return "This booking isn’t set up for rescheduling online.";
    case "SELF_SERVICE_OFF":
    case "RESCHEDULE_OFF":
      return "This studio doesn’t take reschedules online.";
    case "MOVE_LIMIT":
      return "You’ve already used both online reschedules for this booking.";
    case "NOT_UPCOMING":
      return "There’s nothing left to reschedule here. The time may have passed.";
    case "ALREADY_CANCELLED":
      return "This booking has been cancelled.";
    default:
      return "This booking can’t be rescheduled online.";
  }
}

/** "BK-…" this booking was moved from, if anyone (staff or the customer) moved it. */
export function previousBookingNumberOf(row: LookupRow): string | null {
  return text(row.previous_booking_number).trim() || null;
}

/** "YYYY-MM-DDTHH:MM" of every service the cancel sheet shows, or undefined when bookX couldn't be sent the whole list. */
function expectedStartsOf(visit: Visit): string[] | undefined {
  const starts = visit.active.map((r) => `${text(r.date)}T${text(r.start_time).slice(0, 5)}`);
  const readable = starts.every((s) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/.test(s));
  return readable && starts.length >= 1 && starts.length <= 20 ? starts : undefined;
}

export type CancelOutcome =
  | { kind: "cancelled" }
  | { kind: "refused"; code: string; phone: string | null; cutoffHours: number | null }
  | { kind: "signed-out" }
  | { kind: "unconfirmed" };

// Only these say for certain that nothing was cancelled. Anything else (RETRY, UNREACHABLE, a 500, a code we
// don't know) may have gone through, so it keeps its key and is offered as "Try again".
const REFUSALS = new Set([
  "BOOKING_NOT_FOUND",
  "SELF_SERVICE_OFF",
  "STARTED",
  "NOT_UPCOMING",
  "PAID",
  "LOCKED",
  "TOO_LATE",
  "IDEMPOTENCY_KEY_CONFLICT",
  "BOOKING_CHANGED",
  "SERVER_MISCONFIGURED",
]);

/** Sends cancels, keeping one idempotency key per visit until that visit gets a definite answer. */
export function createCanceller(newId: () => string = () => crypto.randomUUID()) {
  const pending = new Map<string, { bookingNumber: string; idempotencyKey: string }>();

  return async function cancel(visit: Visit): Promise<CancelOutcome> {
    let attempt = pending.get(visit.key);
    if (!attempt) {
      attempt = { bookingNumber: text(visit.active[0]?.booking_number), idempotencyKey: newId() };
      pending.set(visit.key, attempt);
    }

    let reply: LookupRow | null = null;
    try {
      const res = await fetch("/api/booking/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ providerSlug: visit.slug, ...attempt, expectedStarts: expectedStartsOf(visit) }),
        signal: AbortSignal.timeout(30_000),
      });
      // Read whatever the status: our route sends the same body with its 401, 403, 400 and 503.
      reply = (await res.json()) as LookupRow | null;
    } catch {
      return { kind: "unconfirmed" };
    }

    if (reply?.ok === true) {
      pending.delete(visit.key);
      return { kind: "cancelled" };
    }
    const code = text(reply?.errorCode);
    // The key stays: this may be the retry of a cancel that went through before the session ran out.
    if (code === "UNAUTHENTICATED") return { kind: "signed-out" };
    if (!REFUSALS.has(code)) return { kind: "unconfirmed" };
    pending.delete(visit.key);
    return {
      kind: "refused",
      code,
      phone: text(reply?.phone) || null,
      cutoffHours: typeof reply?.cutoffHours === "number" ? reply.cutoffHours : null,
    };
  };
}

export type CancelEntry = {
  /** The visit as it was sent. */
  visit: Visit;
  state: "sending" | CancelOutcome;
  /** The customer has closed the sheet on this answer. Only an unconfirmed one is kept after that. */
  seen: boolean;
};

export type CancelSession = {
  /** By visit key. */
  entries: ReadonlyMap<string, CancelEntry>;
  /** "slug:booking_number" the server confirmed cancelled: shown so even if the reload is slow or fails. */
  cancelled: ReadonlySet<string>;
  /** Goes up with every answer after which the list may be out of date. */
  changes: number;
};

const NO_SESSION: CancelSession = { entries: new Map(), cancelled: new Set(), changes: 0 };

/**
 * ZMKT-113: every cancel of this page session and its answer, so an answer that lands after the sheet or the
 * whole page is gone can still be shown. Kept per customer: whoever signs in next on the tab sees none of it.
 */
export function createCancelStore(newId?: () => string) {
  const sessions = new Map<string, { snap: CancelSession; send: ReturnType<typeof createCanceller>; reloaded: number }>();
  const listeners = new Set<() => void>();
  const of = (userId: string) => {
    let s = sessions.get(userId);
    if (!s) sessions.set(userId, (s = { snap: NO_SESSION, send: createCanceller(newId), reloaded: 0 }));
    return s;
  };
  const put = (userId: string, key: string, entry: CancelEntry | null, patch: Partial<CancelSession> = {}) => {
    const s = of(userId);
    const entries = new Map(s.snap.entries);
    if (entry) entries.set(key, entry);
    else entries.delete(key);
    s.snap = { ...s.snap, ...patch, entries };
    listeners.forEach((l) => l());
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get: (userId: string): CancelSession => sessions.get(userId)?.snap ?? NO_SESSION,
    async confirm(userId: string, visit: Visit): Promise<void> {
      const s = of(userId);
      if (s.snap.entries.get(visit.key)?.state === "sending") return;
      put(userId, visit.key, { visit, state: "sending", seen: false });
      // Whatever goes wrong, the visit must not stay on "Cancelling…" for good.
      const state = await s.send(visit).catch((): CancelOutcome => ({ kind: "unconfirmed" }));
      const cancelled =
        state.kind === "cancelled" ? new Set([...s.snap.cancelled, ...visit.active.map((b) => `${visit.slug}:${b.booking_number}`)]) : s.snap.cancelled;
      put(userId, visit.key, { visit, state, seen: false }, { cancelled, changes: s.snap.changes + (state.kind === "signed-out" ? 0 : 1) });
    },
    /** The customer closed this visit's sheet. A cancel still running keeps its answer for later. */
    close(userId: string, key: string) {
      const entry = sessions.get(userId)?.snap.entries.get(key);
      if (!entry || entry.state === "sending") return;
      put(userId, key, entry.state.kind === "unconfirmed" ? { ...entry, seen: true } : null);
    },
    /** True once per new answer: the list should be read again. */
    takeReload(userId: string): boolean {
      const s = sessions.get(userId);
      if (!s || s.reloaded === s.snap.changes) return false;
      s.reloaded = s.snap.changes;
      return true;
    },
  };
}
