import "server-only";
import type { Refusal, RescheduleCode, RescheduleRequest } from "./reschedule-contract";

/**
 * ZMKT-124 / ZAPP-14: asking bookX's marketplace-reschedule about one booking: the secret, the verified emails tried in turn,
 * one time budget and one retry. Used by POST /api/booking/reschedule and by the app's times route.
 */

// One time budget for the whole call: every email, retry and split included. Reads are under the screens' 8 s read timeout.
const MOVE_BUDGET_MS = 10000;
const READ_BUDGET_MS = 7000;
const RETRY_WAIT_MS = 300;
const MIN_RETRY_MS = 2000;
/** bookX cuts a reader's reply at this many rows, silently (ZMKT-101): a reply this long may be incomplete. */
const ROW_CAP = 1000;

// shortcut: per process, resets on deploy; move to a shared store if we run more than one instance
// Reads: one Time step opens with a few reads (busy times and branch rows in 30-day chunks, plus open times per day and tip), and
// every day tapped or refresh adds more, so 120 a minute is far above a person and far below a script.
// Moves: a customer gets 2 per booking; PRICE_CHANGED and TIME_GONE each ask again, so 10 in 10 minutes is generous for a human.
const LIMITS = { read: { max: 120, windowMs: 60_000 }, move: { max: 10, windowMs: 600_000 } };
const hits = new Map<string, number[]>();
export function limited(userId: string, kind: keyof typeof LIMITS): boolean {
  const { max, windowMs } = LIMITS[kind];
  const now = Date.now();
  const id = `${kind}:${userId}`;
  const recent = (hits.get(id) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) {
    hits.set(id, recent);
    return true;
  }
  hits.set(id, [...recent, now]);
  if (hits.size > 2000) for (const [k, v] of hits) if (now - v[v.length - 1] >= LIMITS[k.startsWith("move") ? "move" : "read"].windowMs) hits.delete(k);
  return false;
}

/** Codes bookX answers a refusal with (HTTP 200) that go through to the screens as they are. */
const PASS = new Set<RescheduleCode>([
  "RESCHEDULE_OFF", "TOO_LATE", "NOT_UPCOMING", "STARTED", "ALREADY_CANCELLED", "LOCKED", "PAID", "MOVE_LIMIT", "DATE_TIME_ONLY",
  "TIME_GONE", "TOO_FAR_AHEAD", "PRICE_CHANGED", "BOOKING_CHANGED", "IDEMPOTENCY_KEY_CONFLICT", "BAD_INPUT",
]);

export type Out = { status: number; body: Record<string, unknown> };
export const NOT_FOUND = Symbol("not found");
export const no = (code: RescheduleCode, status: number, extra: Partial<Refusal> = {}): Out => ({ status, body: { ok: false, code, ...extra } });
/** No usable answer: the body carries no code, so a screen treats it as "can't tell" and keeps its key. */
export const lost = (): Out => ({ status: 502, body: { ok: false } });

export type Reply = Record<string, unknown>;
export const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
export const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const reply = (v: unknown): Reply | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Reply) : null);

function extras(json: Reply): Partial<Refusal> {
  const starts = Array.isArray(json.current_starts) && json.current_starts.every((s) => typeof s === "string") ? (json.current_starts as string[]) : null;
  return {
    ...(text(json.deadline) && { deadline: text(json.deadline)! }),
    ...(num(json.new_price) !== null && { newPrice: num(json.new_price)! }),
    ...(num(json.old_price) !== null && { oldPrice: num(json.old_price)! }),
    ...(starts && { currentStarts: starts }),
    ...(text(json.field) && { field: text(json.field)! }),
  };
}

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

export function bookxReschedule({ functionsUrl, secret, isMove }: { functionsUrl: string; secret: string; isMove: boolean }) {
  const deadline = Date.now() + (isMove ? MOVE_BUDGET_MS : READ_BUDGET_MS);
  let firstTryMs = (isMove ? MOVE_BUDGET_MS : READ_BUDGET_MS) * 0.6;

  /** One call. null = no answer. */
  const ask = async (payload: Record<string, unknown>, limitMs = Infinity): Promise<{ status: number; json: Reply | null } | null> => {
    try {
      const res = await fetch(`${functionsUrl}/marketplace-reschedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(Math.min(limitMs, Math.max(0, deadline - Date.now()))),
      });
      let json: unknown = null;
      try {
        json = JSON.parse(await res.text());
      } catch {
        // not JSON: read by status below
      }
      return { status: res.status, json: reply(json) };
    } catch {
      return null;
    }
  };

  /** The answer, or one more try when it was a 503 RETRY or got lost: same payload, so for a move the same key (bookX replays its first answer). */
  const askAgain = async (payload: Record<string, unknown>) => {
    let answer = await ask(payload, firstTryMs);
    const isLost = () => !answer || answer.status === 502 || answer.status === 504;
    if ((answer?.status === 503 && answer.json?.error_code === "RETRY") || (isLost() && deadline - Date.now() >= RETRY_WAIT_MS + MIN_RETRY_MS)) {
      await new Promise((r) => setTimeout(r, RETRY_WAIT_MS));
      answer = await ask(payload);
    }
    return answer;
  };

  /** Every answer that is not a success, as ours. NOT_FOUND = move on to the next email. */
  const refused = (answer: { status: number; json: Reply | null } | null): Out | typeof NOT_FOUND => {
    if (!answer || answer.status === 502 || answer.status === 504) return lost();
    const { status, json } = answer;
    const code = text(json?.error_code);
    if (status === 200 && json?.success === false && code) {
      if (code === "BOOKING_NOT_FOUND") return NOT_FOUND;
      if (code === "ORG_NOT_ENABLED") return no("RESCHEDULE_OFF", 200);
      if (PASS.has(code as RescheduleCode)) return no(code as RescheduleCode, 200, extras(json));
      // The two public reads' own refusals about what we asked.
      if (code === "INVALID_STEP" || code === "INVALID_DATE") return no("BAD_INPUT", 400);
    }
    console.error(`booking reschedule: marketplace-reschedule answered ${status} ${code ?? "(no code)"}`);
    if (status === 503 && code === "RETRY") return no("RETRY", 503);
    if (status === 404 && code === "ORG_NOT_ENABLED") return no("RESCHEDULE_OFF", 200);
    if (status === 400) return no("BAD_INPUT", 400);
    // 401 (our secret), 404 (their deploy), 500, or a 200 refusal we don't know: bookX did nothing we can rely on, and asking again with the same key is safe.
    // ZMKT-132: except a 500 on a move, which can't prove nothing changed: it falls through to lost, like a reply that never came.
    if ([401, 404].includes(status) || (status === 500 && !isMove) || (status === 200 && json?.success === false)) return no("UNAVAILABLE", 503);
    return lost();
  };

  /** busy_times / branch_busy over [start, end]: a reply as long as bookX's cap may be cut short, so it is read again in halves. */
  const rowsOver = async (payload: (start: string, end: string) => Record<string, unknown>, start: string, end: string): Promise<unknown[] | Out | typeof NOT_FOUND> => {
    const answer = await askAgain(payload(start, end));
    if (!(answer?.status === 200 && answer.json?.success === true)) return refused(answer);
    const rows = answer.json.rows;
    if (!Array.isArray(rows)) return lost();
    if (rows.length < ROW_CAP) return rows;
    const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
    if (days < 1) return no("UNAVAILABLE", 503); // one day still cut short: unknown must never look free
    const mid = addDays(start, Math.floor(days / 2));
    const [a, b] = await Promise.all([rowsOver(payload, start, mid), rowsOver(payload, addDays(mid, 1), end)]);
    if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
    return Array.isArray(a) ? b : a;
  };

  /** ZMKT-137: a wait before the first try must not take the retry's time away. `left` = the budget before that wait. */
  const keepRetryTime = (left: number) => {
    if (left - firstTryMs >= RETRY_WAIT_MS + MIN_RETRY_MS) firstTryMs = Math.min(firstTryMs, deadline - Date.now() - RETRY_WAIT_MS - MIN_RETRY_MS);
  };

  return { deadline, askAgain, refused, rowsOver, keepRetryTime };
}

type ReadRequest = Exclude<RescheduleRequest, { action: "move" }>;

/** One of the three busy-time reads, as the reply our route sends. One email at a time: only a definite "not found" moves on. */
export async function readReschedule(
  config: { functionsUrl: string; secret: string },
  orgSlug: string,
  emails: string[],
  body: ReadRequest
): Promise<Out> {
  const { askAgain, refused, rowsOver } = bookxReschedule({ ...config, isMove: false });
  for (const email of emails) {
    const base = { org_slug: orgSlug, booking_number: body.bookingNumber, email, action: body.action };
    let result: Out | typeof NOT_FOUND;
    if (body.action === "open_times") {
      const answer = await askAgain({ ...base, branch_id: body.branchId, date: body.date, rows: body.rows.map((r) => ({ service_id: r.serviceId, therapist_id: r.therapistId })), step_min: body.stepMin });
      const json = answer?.status === 200 && answer.json?.success === true ? answer.json : null;
      if (!json) result = refused(answer);
      else result = Array.isArray(json.times) ? { status: 200, body: { ok: true, data: { times: json.times } } } : lost();
    } else {
      const extra = body.action === "branch_busy" ? { service_id: body.serviceId, duration_minutes: body.durationMinutes } : {};
      const rows = await rowsOver((start, end) => ({ ...base, branch_id: body.branchId, start_date: start, end_date: end, ...extra }), body.startDate, body.endDate);
      result = Array.isArray(rows) ? { status: 200, body: { ok: true, data: rows } } : rows;
    }
    if (result !== NOT_FOUND) return result;
  }
  // Not theirs under any verified email, or no such booking: deliberately one answer.
  return no("BOOKING_NOT_FOUND", 200);
}
