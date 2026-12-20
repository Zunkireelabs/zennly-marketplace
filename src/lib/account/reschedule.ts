import { timeToMinutes } from "@/lib/booking/engine-availability";
import type { Moved, MoveReply, MoveRequest, Refusal, RescheduleCode, RescheduleMode } from "@/lib/booking/reschedule-contract";
import { RESCHEDULE_PATH } from "@/lib/booking/reschedule-contract";
import { splitAppointments, type Visit } from "./appointments";
import type { LookupResult, LookupRow } from "./studio-lookup";

/** ZMKT-125: what the reschedule screens read off the booking, and how a move is sent. No React in here. */

const text = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The visit holding this booking number, and whether it is still upcoming. null = not among this customer's bookings at the studio. */
export function findVisit(result: LookupResult | undefined, slug: string, bookingNumber: string, now: Date): { visit: Visit; upcoming: boolean } | null {
  if (!result?.reachable) return null;
  const { upcoming, past } = splitAppointments([{ slug, bookings: result.bookings }], now);
  const has = (v: Visit) => v.rows.some((r) => text(r.booking_number) === bookingNumber);
  const up = upcoming.find(has);
  if (up) return { visit: up, upcoming: true };
  const old = past.find(has);
  return old ? { visit: old, upcoming: false } : null;
}

/** One service of the booking as it is now. */
export type BookedRow = {
  serviceId: string;
  name: string;
  minutes: number;
  /** null = "studio assigns". */
  personId: string | null;
  personName: string | null;
  price: number | null;
  date: string;
  start: string;
};

export function bookedRows(visit: Visit): BookedRow[] {
  return visit.active.map((r) => {
    const start = text(r.start_time).slice(0, 5);
    const end = text(r.end_time).slice(0, 5);
    const span = start && end ? timeToMinutes(end) - timeToMinutes(start) : 0;
    return {
      serviceId: text(r.service_id),
      name: text(r.service_name_snapshot) || text(r.service_name) || "Service",
      minutes: span > 0 ? span : (num(r.service_duration_snapshot) ?? 0),
      personId: text(r.therapist_id) || null,
      personName: text(r.therapist_name_snapshot) || null,
      price: num(r.final_amount),
      date: text(r.date),
      start,
    };
  });
}

/** What the visit costs now (null: a price is missing, so no total). */
export function bookedTotal(rows: readonly BookedRow[]): number | null {
  return rows.length > 0 && rows.every((r) => r.price !== null) ? rows.reduce((sum, r) => sum + (r.price as number), 0) : null;
}

export type RescheduleInfo = {
  /** false: bookX said no (see `reason`). true also when bookX sent no answer yet: the route decides then. */
  allowed: boolean;
  /** bookX sent its answer (migration 524 live). */
  known: boolean;
  reason: RescheduleCode | string | null;
  mode: RescheduleMode;
  movesLeft: number | null;
  /** Hours before the visit that online rescheduling closes. null when not sent, or not a plain number of hours. */
  cutoffHours: number | null;
  phone: string | null;
  branchId: string | null;
};

/** bookX's `reschedule` for the visit. Optional: it arrives with bookX 524, and until then the route is the judge. */
export function rescheduleInfoOf(visit: Visit): RescheduleInfo {
  const first = visit.active[0];
  const row = visit.active.find((r) => r.reschedule && typeof r.reschedule === "object") ?? first;
  const r = (row?.reschedule && typeof row.reschedule === "object" ? row.reschedule : null) as LookupRow | null;
  const branch = (row?.branch && typeof row.branch === "object" ? row.branch : {}) as LookupRow;
  const gap = r && first ? (Date.parse(`${text(first.date)}T${text(first.start_time)}+05:45`) - Date.parse(text(r.deadline))) / 3_600_000 : NaN;
  return {
    allowed: r ? r.can_reschedule === true : true,
    known: r !== null,
    reason: r ? text(r.reason) || null : null,
    // Two or more services are never a professional change, whatever was sent.
    mode: visit.active.length === 1 && (!r || r.mode === "full") ? "full" : "date_time_only",
    movesLeft: r ? num(r.moves_left) : null,
    cutoffHours: Number.isInteger(gap) && gap >= 0 && gap <= 168 ? gap : null,
    phone: text(branch.phone) || null,
    branchId: text(branch.id) || null,
  };
}

/** Is a start inside the reschedule cut-off, counted from now on the studio's clock? */
export function insideCutoff(date: string, time: string, cutoffHours: number | null, now: Date): boolean {
  if (cutoffHours === null || cutoffHours <= 0) return false;
  const start = Date.parse(`${date}T${time.slice(0, 5)}:00+05:45`);
  return start - now.getTime() < cutoffHours * 3_600_000;
}

/** ZMKT-137: the day and time picked are the ones the booking has now, and the professional is not being changed. The route says the same from bookX's own read. */
export const isNoChange = (current: Pick<BookedRow, "date" | "start">, date: string, time24: string | undefined, personChanged: boolean) =>
  time24 !== undefined && date === current.date && time24.slice(0, 5) === current.start && !personChanged;

/** ZMKT-139: what Review is told about the new professional. Only a person who actually changes is passed on; untouched, Review says the same on both sides. */
export const newPeopleOf = (single: boolean, mode: RescheduleMode, personChanged: boolean, newName: string | null): (string | null)[] =>
  single && mode === "full" && personChanged ? [newName] : [];

/** "YYYY-MM-DDTHH:MM" of every open service, or undefined when it can't be sent whole. */
export function startsOf(visit: Visit): string[] | undefined {
  const starts = visit.active.map((r) => `${text(r.date)}T${text(r.start_time).slice(0, 5)}`);
  const ok = starts.every((s) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/.test(s));
  return ok && starts.length >= 1 && starts.length <= 20 ? starts : undefined;
}

// ---- sending ----

export type MoveOutcome =
  | { kind: "moved"; moved: Moved }
  | { kind: "refused"; refusal: Refusal }
  /** The route answered "busy / temporarily unavailable". Nothing is known to have moved; the same key stays. */
  | { kind: "again"; code: "RETRY" | "UNAVAILABLE" | "RATE_LIMITED" }
  | { kind: "signed-out" }
  /** No usable answer: it may have gone through. The same key stays, so trying again can't move it twice. */
  | { kind: "unconfirmed" }
  /** A different ask for this booking is still out. Nothing new was sent; wait for that one to settle. */
  | { kind: "pending" };

export type MoveInput = Omit<MoveRequest, "action" | "key">;

// Only these say, for certain, that nothing moved and a new attempt is a new question.
const AGAIN = new Set<RescheduleCode>(["RETRY", "UNAVAILABLE", "RATE_LIMITED"]);
const CODES = new Set<string>([
  "BOOKING_NOT_FOUND", "RESCHEDULE_OFF", "TOO_LATE", "NOT_UPCOMING", "STARTED", "ALREADY_CANCELLED", "LOCKED", "PAID", "MOVE_LIMIT",
  "DATE_TIME_ONLY", "TIME_GONE", "NO_CHANGE", "TOO_FAR_AHEAD", "PRICE_CHANGED", "BOOKING_CHANGED", "IDEMPOTENCY_KEY_CONFLICT", "BAD_INPUT", ...AGAIN,
]);

const sameAsk = (a: MoveInput, b: MoveInput) =>
  a.newDate === b.newDate &&
  a.newStart === b.newStart &&
  a.professionalId === b.professionalId &&
  a.expectedPrice === b.expectedPrice &&
  a.expectedStarts.join() === b.expectedStarts.join();

function readMoved(v: unknown): Moved | null {
  const m = v as Moved | null;
  return m && typeof m.bookingNumber === "string" && typeof m.start === "string" && m.price && typeof m.price.new === "number" ? m : null;
}

/**
 * Sends moves, one idempotency key per attempt. The key is kept while the answer is unknown (a retry of the same ask is
 * the same attempt) and dropped on any definite answer, so PRICE_CHANGED's confirm goes with a NEW key. A different ask
 * never reuses a key. A second send while one is out is the first send (a double tap sends one move).
 */
export function createMover(newId: () => string = () => crypto.randomUUID(), fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const attempts = new Map<string, { key: string; ask: MoveInput }>();
  const inFlight = new Map<string, { ask: MoveInput; p: Promise<MoveOutcome> }>();

  async function send(input: MoveInput): Promise<MoveOutcome> {
    const id = `${input.studio}:${input.bookingNumber}`;
    let attempt = attempts.get(id);
    if (!attempt || !sameAsk(attempt.ask, input)) attempts.set(id, (attempt = { key: newId(), ask: input }));

    let status = 0;
    let reply: (Partial<MoveReply> & { code?: string }) | null = null;
    try {
      const res = await fetchImpl(RESCHEDULE_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...input, action: "move", key: attempt.key } satisfies MoveRequest),
        signal: AbortSignal.timeout(30_000),
      });
      status = res.status;
      // Read whatever the status: the route sends the same body with its 4xx and 5xx.
      reply = await res.json().catch(() => null);
    } catch {
      return { kind: "unconfirmed" };
    }

    if (status === 401) return { kind: "signed-out" };
    const moved = reply?.ok === true ? readMoved((reply as { moved?: unknown }).moved) : null;
    if (moved) {
      attempts.delete(id);
      return { kind: "moved", moved };
    }
    const code = reply?.ok === false ? text((reply as Refusal).code) : "";
    if (!CODES.has(code)) return { kind: "unconfirmed" };
    if (AGAIN.has(code as RescheduleCode)) return { kind: "again", code: code as "RETRY" | "UNAVAILABLE" | "RATE_LIMITED" };
    attempts.delete(id);
    return { kind: "refused", refusal: reply as Refusal };
  }

  return {
    move(input: MoveInput): Promise<MoveOutcome> {
      const id = `${input.studio}:${input.bookingNumber}`;
      const running = inFlight.get(id);
      // Only an identical ask joins the one that is out. A different one is not sent and not given that one's answer.
      if (running) return sameAsk(running.ask, input) ? running.p : Promise.resolve({ kind: "pending" });
      const p = send(input).catch((): MoveOutcome => ({ kind: "unconfirmed" })).finally(() => inFlight.delete(id));
      inFlight.set(id, { ask: input, p });
      return p;
    },
  };
}

/** A move that happened, kept until the customer has been told (ZMKT-129). `bookingNumber` is the one the link was opened for. */
export type KeptMove = {
  key: string;
  slug: string;
  bookingNumber: string;
  moved: Moved;
  /** The booking as it was before, for the Done screen. */
  rows: BookedRow[];
  studioName: string;
  studioImage: string | null;
  seen: boolean;
};

const NO_MOVES: readonly KeptMove[] = [];

/**
 * ZMKT-129: sends moves and keeps each "moved" answer per signed-in customer, like createCancelStore does for cancels. The
 * send outlives the page, so an answer that lands after the customer left is still recorded, and Appointments is still
 * asked to read the list again. Nothing here is React: the page reads it with useSyncExternalStore.
 */
export function createMoveStore() {
  // One mover per customer: its dedupe and idempotency keys must never be shared with whoever signs in next on the tab.
  const movers = new Map<string, ReturnType<typeof createMover>>();
  const moverOf = (userId: string) => movers.get(userId) ?? movers.set(userId, createMover()).get(userId)!;
  const kept = new Map<string, readonly KeptMove[]>();
  const listeners = new Set<() => void>();
  const set = (userId: string, list: readonly KeptMove[]) => {
    kept.set(userId, list);
    listeners.forEach((l) => l());
  };
  const patch = (userId: string, key: string, change: Partial<KeptMove> | null) => {
    const list = kept.get(userId) ?? NO_MOVES;
    if (!list.some((k) => k.key === key)) return;
    set(userId, change ? list.map((k) => (k.key === key ? { ...k, ...change } : k)) : list.filter((k) => k.key !== key));
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get: (userId: string): readonly KeptMove[] => kept.get(userId) ?? NO_MOVES,
    /** `synced` is the list being read again after a move that happened, null for any other answer. */
    async move(
      userId: string,
      input: MoveInput,
      ctx: { rows: BookedRow[]; studioName: string; studioImage: string | null; onScreen?: () => boolean },
      reload: () => Promise<boolean>
    ): Promise<{ out: MoveOutcome; synced: Promise<boolean> | null }> {
      const out = await moverOf(userId).move(input);
      if (out.kind !== "moved") return { out, synced: null };
      const key = `${input.studio}:${input.bookingNumber}`;
      // Told already when the customer is still on the page that shows the answer; unseen when they left.
      const entry: KeptMove = { key, slug: input.studio, bookingNumber: input.bookingNumber, moved: out.moved, rows: ctx.rows, studioName: ctx.studioName, studioImage: ctx.studioImage, seen: ctx.onScreen?.() ?? false };
      set(userId, [...(kept.get(userId) ?? NO_MOVES).filter((k) => k.key !== key), entry]);
      return { out, synced: reload().catch(() => false) };
    },
    markSeen: (userId: string, key: string) => patch(userId, key, { seen: true }),
    /**
     * Appointments is showing what was kept: mark it all seen, and read the list again with the provider that is mounted NOW
     * (the reload a move captured belongs to the provider of the page it was sent from, which may be gone).
     */
    tell(userId: string, reload: () => Promise<boolean>) {
      const list = kept.get(userId) ?? NO_MOVES;
      if (list.every((k) => k.seen)) return;
      set(userId, list.map((k) => ({ ...k, seen: true })));
      void reload().catch(() => false);
    },
    dismiss: (userId: string, key: string) => patch(userId, key, null),
  };
}

/** Outside any component, so a move and its answer outlive leaving and reopening the page. */
export const moves = createMoveStore();

/** The day the Time step opens on, for what is shown AND for the times asked about: the pick, else the booking's own day, never before today. */
export const startDay = (picked: string | undefined, current: string, today: string) => (picked && picked >= today ? picked : current >= today ? current : today);

/**
 * `shown`: the new price to put on screen; null = we couldn't read it (never the old total passed off as the new one).
 * `asked`: what Confirm sends for the route to compare. An unread price falls back to the old total; PRICE_CHANGED is the safety net.
 * `override` is the price the route last refused with; `picked` is what the professional's price read gave (undefined = still loading).
 */
export function newPrices(override: number | undefined | null, picked: number | undefined | null, oldTotal: number) {
  const shown = override ?? picked ?? null;
  return { shown, asked: shown ?? oldTotal };
}

// ---- words ----

/** Why this can't be moved, in one plain line. A lookup reason or a refusal code. */
export function refusalLine(code: string | null, cutoffHours: number | null): string {
  switch (code) {
    case "TOO_LATE":
      return cutoffHours
        ? `Online rescheduling closes ${cutoffHours} ${cutoffHours === 1 ? "hour" : "hours"} before the appointment.`
        : "It’s too close to the appointment to reschedule online.";
    case "PAID":
      return "This booking has a payment on it, so the studio has to reschedule it for you.";
    case "MOVE_LIMIT":
      return "You’ve already rescheduled this booking as many times as you can online.";
    case "RESCHEDULE_OFF":
    case "SELF_SERVICE_OFF":
      return "This studio doesn’t offer rescheduling online.";
    case "LOCKED":
      return "The studio has closed its books for this day, so it can’t be rescheduled online.";
    case "STARTED":
      return "This visit has already started, so it can’t be rescheduled online.";
    case "ALREADY_CANCELLED":
      return "This booking has been cancelled, so it can’t be rescheduled.";
    case "NOT_UPCOMING":
      return "This visit has passed, so it can’t be rescheduled.";
    case "TOO_FAR_AHEAD":
      return "That day is too far ahead to book online. Pick an earlier day.";
    case "DATE_TIME_ONLY":
      return "This booking can only change its date and time online, not who does it.";
    case "NOT_MARKETPLACE":
    case "BOOKING_NOT_FOUND":
      return "This booking can’t be rescheduled online.";
    default:
      return "This booking can’t be rescheduled online.";
  }
}

/** Refusals where the customer picks another time: the flow goes back to the Time step with the times refreshed. */
export const backToTimes = (code: string) => code === "TIME_GONE" || code === "TOO_FAR_AHEAD" || code === "NO_CHANGE";

/** Codes where the answer is "ask the studio". */
export const CONTACT_STUDIO = new Set(["TOO_LATE", "PAID", "MOVE_LIMIT", "RESCHEDULE_OFF", "LOCKED", "STARTED", "ALREADY_CANCELLED", "NOT_UPCOMING", "DATE_TIME_ONLY", "BOOKING_NOT_FOUND"]);

// ---- the customer's choices on the Time step ----

/** The day, the time and the professional chosen so far, and whether the people list is open. */
export type Choice = { date: string | undefined; time: string | undefined; personId: string | null; personOpen: boolean };

/** Picking someone sets them and closes the list again; the times are read for the new choice. */
export const pickPerson = (c: Choice, personId: string | null): Choice => ({ ...c, personId, personOpen: false });

/** Change opens the list; tapping it again closes it. */
export const togglePersons = (c: Choice): Choice => ({ ...c, personOpen: !c.personOpen });
