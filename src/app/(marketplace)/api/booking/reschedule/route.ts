import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/account/server";
import { verifiedEmails } from "@/lib/account/verified-emails";
import { isSameOriginJson, noStore } from "@/lib/supabase/api";
import { engineId } from "@/lib/booking/engine-id";
import { prisma } from "@/lib/prisma";
import { sendBookingReschedule } from "@/lib/booking/reschedule-email";
import { bookedRows, findVisit, rescheduleInfoOf } from "@/lib/account/reschedule";
import { lookupOne } from "@/lib/account/studio-lookup-fetch";
import type { Moved, Refusal, RescheduleCode } from "@/lib/booking/reschedule-contract";

/**
 * ZMKT-124: a customer moves their own booking, and the free-time reads that go with it, through bookX's
 * marketplace-reschedule (docs/reschedule-move-wrappers.md in bookX). Our contract is reschedule-contract.ts;
 * the screens (createMover, createRescheduleReader) read nothing else.
 *
 * Same rules as the cancel route: the browser never names an email (only our verified ones go to bookX, one at a time,
 * and only BOOKING_NOT_FOUND moves on to the next), and one time budget covers every email and retry.
 *
 * HTTP status is a hint; the screens read the body: { ok:true, moved } / { ok:true, data } / { ok:false, code, ... }.
 * A body with no known code means "we can't tell": for a move the screen keeps its key, so asking again can't move twice.
 */

const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);
// bookX's own ids (branch, service, professional) are engineId; only our idempotency key is a real v4.
const uuid = z.string().uuid();
const who = { studio: z.string().min(1).max(200), bookingNumber: z.string().min(1).max(100) };
const Body = z.discriminatedUnion("action", [
  z.object({ ...who, action: z.literal("busy_times"), branchId: engineId, startDate: date, endDate: date }),
  z.object({ ...who, action: z.literal("branch_busy"), branchId: engineId, startDate: date, endDate: date, serviceId: engineId.optional(), durationMinutes: z.number().int().min(1).max(1440).optional() }),
  z.object({
    ...who,
    action: z.literal("open_times"),
    branchId: engineId,
    date,
    rows: z.array(z.object({ serviceId: engineId, therapistId: engineId.nullable() })).min(1).max(10),
    stepMin: z.union([z.literal(15), z.literal(30)]).optional(),
  }),
  z.object({
    ...who,
    action: z.literal("move"),
    key: uuid,
    newDate: date,
    newStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    professionalId: engineId.nullable(),
    expectedPrice: z.number().finite().min(0).max(100_000_000),
    expectedStarts: z.array(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/)).min(1).max(20),
  }),
]);
type Parsed = z.infer<typeof Body>;

// One time budget for the whole call: every email, retry and split included. Reads are under the screens' 8 s read timeout.
const MOVE_BUDGET_MS = 10000;
const READ_BUDGET_MS = 7000;
const RETRY_WAIT_MS = 300;
const MIN_RETRY_MS = 2000;
/** ZMKT-137: the read of the booking as it is now, before a move. Taken from the move's own budget. */
const LOOKUP_MS = 3000;
/** bookX cuts a reader's reply at this many rows, silently (ZMKT-101): a reply this long may be incomplete. */
const ROW_CAP = 1000;

// shortcut: per process, resets on deploy; move to a shared store if we run more than one instance
// Reads: one Time step opens with a few reads (busy times and branch rows in 30-day chunks, plus open times per day and tip), and
// every day tapped or refresh adds more, so 120 a minute is far above a person and far below a script.
// Moves: a customer gets 2 per booking; PRICE_CHANGED and TIME_GONE each ask again, so 10 in 10 minutes is generous for a human.
const LIMITS = { read: { max: 120, windowMs: 60_000 }, move: { max: 10, windowMs: 600_000 } };
const hits = new Map<string, number[]>();
function limited(userId: string, kind: keyof typeof LIMITS): boolean {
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

type Out = { status: number; body: Record<string, unknown> };
const NOT_FOUND = Symbol("not found");
const no = (code: RescheduleCode, status: number, extra: Partial<Refusal> = {}): Out => ({ status, body: { ok: false, code, ...extra } });
/** No usable answer: the body carries no code, so a screen treats it as "can't tell" and keeps its key. */
const lost = (): Out => ({ status: 502, body: { ok: false } });

type Reply = Record<string, unknown>;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const reply = (v: unknown): Reply | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Reply) : null);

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

/** bookX's success body as our Moved. null = not whole: treated as a lost reply, never as a guess. */
function toMoved(json: Reply): Moved | null {
  const price = reply(json.price);
  const pro = reply(json.professional) ?? {};
  const services = Array.isArray(json.services) ? json.services.map(reply) : null;
  const bookingNumber = text(json.booking_number);
  const previousBookingNumber = text(json.previous_booking_number);
  const start = text(json.start);
  const end = text(json.end);
  const movesLeft = num(json.moves_left);
  if (!bookingNumber || !previousBookingNumber || !start || !end || movesLeft === null || !services || services.some((s) => !s || !text(s.name) || !text(s.start))) return null;
  if (!price || num(price.old) === null || num(price.new) === null || typeof price.changed !== "boolean") return null;
  return {
    bookingNumber,
    previousBookingNumber,
    start,
    end,
    professional: { id: text(pro.id), name: text(pro.name) },
    services: services.map((s) => ({ name: text(s!.name)!, start: text(s!.start)!, professional: text(s!.professional) })),
    price: { old: num(price.old)!, new: num(price.new)!, changed: price.changed },
    movesLeft,
    replayed: json.replayed === true,
  };
}

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

export async function POST(request: NextRequest) {
  if (process.env.RESCHEDULE_ENABLED !== "on") return NextResponse.json({ ok: false, code: "RESCHEDULE_OFF" }, { status: 404, headers: noStore });
  const send = ({ status, body }: Out) => NextResponse.json(body, { status, headers: noStore });
  if (!isSameOriginJson(request)) return send(no("BAD_INPUT", 403));

  // Until the first request to bookX nothing can have moved, so a failure here is a plain "unavailable".
  let user, body: Parsed, orgSlug: string | null | undefined, studioName: string | undefined, emails: string[];
  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_SELF_SERVICE_SECRET;
  const lookupSecret = process.env.BOOK_SPA_MARKETPLACE_SECRET;
  try {
    user = await getSessionUser();
    if (!user) return send(no("UNAVAILABLE", 401));

    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return send(no("BAD_INPUT", 400));
    body = parsed.data;
    if (limited(user.id, body.action === "move" ? "move" : "read")) return send(no("RATE_LIMITED", 429));

    if (!prisma || !functionsUrl || !secret) return send(no("UNAVAILABLE", 503));
    // A move is checked against the booking as it is now (ZMKT-137): without that secret it can't be, so it does not go ahead.
    if (body.action === "move" && !lookupSecret) {
      console.error("booking reschedule: BOOK_SPA_MARKETPLACE_SECRET is not set, so a move cannot be checked; refusing every move");
      return send(no("UNAVAILABLE", 503));
    }
    const provider = await prisma.provider.findUnique({ where: { slug: body.studio }, select: { engineProviderId: true, name: true } });
    orgSlug = provider?.engineProviderId;
    studioName = provider?.name;
    if (!orgSlug) return send(no("BOOKING_NOT_FOUND", 200));

    emails = await verifiedEmails(user.id, user.email);
  } catch (err) {
    console.error("booking reschedule: failed before asking bookX:", err instanceof Error ? err.message : err);
    return send(no("UNAVAILABLE", 503));
  }

  const isMove = body.action === "move";
  const deadline = Date.now() + (isMove ? MOVE_BUDGET_MS : READ_BUDGET_MS);
  let firstTryMs = (isMove ? MOVE_BUDGET_MS : READ_BUDGET_MS) * 0.6;
  const fields = (email: string, range?: [string, string]): Record<string, unknown> => {
    const base = { org_slug: orgSlug, booking_number: body.bookingNumber, email, action: body.action };
    switch (body.action) {
      case "busy_times":
        return { ...base, branch_id: body.branchId, start_date: range![0], end_date: range![1] };
      case "branch_busy":
        return { ...base, branch_id: body.branchId, start_date: range![0], end_date: range![1], service_id: body.serviceId, duration_minutes: body.durationMinutes };
      case "open_times":
        return { ...base, branch_id: body.branchId, date: body.date, rows: body.rows.map((r) => ({ service_id: r.serviceId, therapist_id: r.therapistId })), step_min: body.stepMin };
      case "move":
        return {
          ...base,
          idempotency_key: body.key,
          new_date: body.newDate,
          new_start: body.newStart,
          professional_id: body.professionalId,
          expected_price: body.expectedPrice,
          expected_starts: body.expectedStarts,
        };
    }
  };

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
  const rowsOver = async (email: string, start: string, end: string): Promise<unknown[] | Out | typeof NOT_FOUND> => {
    const answer = await askAgain(fields(email, [start, end]));
    if (!(answer?.status === 200 && answer.json?.success === true)) return refused(answer);
    const rows = answer.json.rows;
    if (!Array.isArray(rows)) return lost();
    if (rows.length < ROW_CAP) return rows;
    const days = Math.round((Date.parse(end) - Date.parse(start)) / 864e5);
    if (days < 1) return no("UNAVAILABLE", 503); // one day still cut short: unknown must never look free
    const mid = addDays(start, Math.floor(days / 2));
    const [a, b] = await Promise.all([rowsOver(email, start, mid), rowsOver(email, addDays(mid, 1), end)]);
    if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
    return Array.isArray(a) ? b : a;
  };

  /**
   * ZMKT-137: bookX's lookup (the only read of the booking itself) says what this booking is NOW. A move to the day, time and
   * person it already has is refused here, before bookX is asked and before any email. null = go on and ask bookX (also when the read failed).
   * Only the booking's CURRENT number is checked: a retry of a move that already went through carries the OLD number and the
   * same key, and by then the booking equals what was asked, so refusing it would break the replay. bookX decides those.
   */
  const noChange = async (email: string): Promise<Out | null> => {
    if (body.action !== "move") return null;
    const left = deadline - Date.now();
    const look = await lookupOne(orgSlug!, email, functionsUrl!, lookupSecret!, Math.min(LOOKUP_MS, Math.max(0, deadline - Date.now())));
    // The wait for the lookup must not take the retry's time away: if a retry fitted before it, the first try gives up early so it still does.
    if (left - firstTryMs >= RETRY_WAIT_MS + MIN_RETRY_MS) firstTryMs = Math.min(firstTryMs, deadline - Date.now() - RETRY_WAIT_MS - MIN_RETRY_MS);
    // Not read: the guard is skipped and bookX decides. Refusing here could say "not changed" about a move bookX already made and whose
    // reply was lost; the customer's retry (same key) must reach bookX to be replayed. shortcut: a no-change can slip through only while the lookup is down.
    if (!look.reachable) {
      console.error("booking reschedule: could not read the booking before the move; skipping the no-change check");
      return null;
    }
    const at = findVisit(look, body.studio, body.bookingNumber, new Date());
    if (!at?.upcoming || !at.visit.active.some((r) => r.booking_number === body.bookingNumber)) return null;
    const first = bookedRows(at.visit)[0];
    if (!first || body.newDate !== first.date || body.newStart !== first.start) return null;
    return rescheduleInfoOf(at.visit).mode === "date_time_only" || body.professionalId === first.personId ? no("NO_CHANGE", 200) : null;
  };

  // One email at a time. Only a definite "not found" moves on to the next one.
  for (const email of emails) {
    let result: Out | typeof NOT_FOUND;
    if (body.action === "busy_times" || body.action === "branch_busy") {
      const rows = await rowsOver(email, body.startDate, body.endDate);
      result = Array.isArray(rows) ? { status: 200, body: { ok: true, data: rows } } : rows;
    } else {
      const same = await noChange(email);
      if (same) return send(same);
      const answer = await askAgain(fields(email));
      const json = answer?.status === 200 && answer.json?.success === true ? answer.json : null;
      if (!json) result = refused(answer);
      else if (body.action === "open_times") result = Array.isArray(json.times) ? { status: 200, body: { ok: true, data: { times: json.times } } } : lost();
      else {
        const moved = toMoved(json);
        result = moved ? { status: 200, body: { ok: true, moved } } : lost();
        // Every success sends, replayed or not: a first reply that was lost comes back as replayed:true, and then this is the only chance to send it.
        // Duplicates are stopped by the once-key (marked after a send works, on this instance) and by Resend's Idempotency-Key on the same id (24 h).
        if (moved) {
          const { id: userId, email: sessionEmail } = user;
          const { key, expectedStarts } = body;
          // Never awaited and never allowed to affect the move: the reply goes out first.
          const sendEmail = () =>
            Promise.resolve()
              .then(async () => {
                const profile = await prisma!.profile.findUnique({ where: { id: userId }, select: { firstName: true } }).catch(() => null);
                await sendBookingReschedule({
                  to: sessionEmail ?? email,
                  onceKey: `reschedule:${userId}:${key}`,
                  profileFirstName: profile?.firstName,
                  studioName,
                  was: { starts: expectedStarts, number: moved.previousBookingNumber, price: moved.price.old },
                  moved,
                });
              })
              .catch((err) => console.error("booking reschedule email failed:", err instanceof Error ? err.message : err));
          try {
            after(sendEmail);
          } catch {
            void sendEmail();
          }
        }
      }
    }
    if (result !== NOT_FOUND) return send(result);
  }

  // Not theirs under any verified email, or no such booking: deliberately one answer.
  return send(no("BOOKING_NOT_FOUND", 200));
}
