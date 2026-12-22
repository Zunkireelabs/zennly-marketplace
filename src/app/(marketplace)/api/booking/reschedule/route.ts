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
import { bookxReschedule, limited, lost, no, NOT_FOUND, num, readReschedule, reply, text, type Out, type Reply } from "@/lib/booking/reschedule-bookx";
import type { Moved } from "@/lib/booking/reschedule-contract";

/**
 * ZMKT-124: a customer moves their own booking, and the free-time reads that go with it, through bookX's
 * marketplace-reschedule (docs/reschedule-move-wrappers.md in bookX). Our contract is reschedule-contract.ts;
 * the screens (createMover, createRescheduleReader) read nothing else.
 *
 * The calls to bookX live in lib/booking/reschedule-bookx.ts, shared with the app's times route (ZAPP-14).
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

/** ZMKT-137: the read of the booking as it is now, before a move. Taken from the move's own budget. */
const LOOKUP_MS = 3000;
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

  const config = { functionsUrl, secret };
  if (body.action !== "move") return send(await readReschedule(config, orgSlug, emails, body));

  const { deadline, askAgain, refused, keepRetryTime } = bookxReschedule({ ...config, isMove: true });
  const move = body;
  const fields = (email: string): Record<string, unknown> => ({
    org_slug: orgSlug,
    booking_number: move.bookingNumber,
    email,
    action: move.action,
    idempotency_key: move.key,
    new_date: move.newDate,
    new_start: move.newStart,
    professional_id: move.professionalId,
    expected_price: move.expectedPrice,
    expected_starts: move.expectedStarts,
  });

  /**
   * ZMKT-137: bookX's lookup (the only read of the booking itself) says what this booking is NOW. A move to the day, time and
   * person it already has is refused here, before bookX is asked and before any email. null = go on and ask bookX (also when the read failed).
   * Only the booking's CURRENT number is checked: a retry of a move that already went through carries the OLD number and the
   * same key, and by then the booking equals what was asked, so refusing it would break the replay. bookX decides those.
   */
  const noChange = async (email: string): Promise<Out | null> => {
    const left = deadline - Date.now();
    const look = await lookupOne(orgSlug!, email, functionsUrl!, lookupSecret!, Math.min(LOOKUP_MS, Math.max(0, deadline - Date.now())));
    // The wait for the lookup must not take the retry's time away: if a retry fitted before it, the first try gives up early so it still does.
    keepRetryTime(left);
    // Not read: the guard is skipped and bookX decides. Refusing here could say "not changed" about a move bookX already made and whose
    // reply was lost; the customer's retry (same key) must reach bookX to be replayed. shortcut: a no-change can slip through only while the lookup is down.
    if (!look.reachable) {
      console.error("booking reschedule: could not read the booking before the move; skipping the no-change check");
      return null;
    }
    const at = findVisit(look, move.studio, move.bookingNumber, new Date());
    if (!at?.upcoming || !at.visit.active.some((r) => r.booking_number === move.bookingNumber)) return null;
    const first = bookedRows(at.visit)[0];
    if (!first || move.newDate !== first.date || move.newStart !== first.start) return null;
    return rescheduleInfoOf(at.visit).mode === "date_time_only" || move.professionalId === first.personId ? no("NO_CHANGE", 200) : null;
  };

  // One email at a time. Only a definite "not found" moves on to the next one.
  for (const email of emails) {
    let result: Out | typeof NOT_FOUND;
    const same = await noChange(email);
    if (same) return send(same);
    const answer = await askAgain(fields(email));
    const json = answer?.status === 200 && answer.json?.success === true ? answer.json : null;
    if (!json) result = refused(answer);
    else {
      const moved = toMoved(json);
      result = moved ? { status: 200, body: { ok: true, moved } } : lost();
      // Every success sends, replayed or not: a first reply that was lost comes back as replayed:true, and then this is the only chance to send it.
      // Duplicates are stopped by the once-key (marked after a send works, on this instance) and by Resend's Idempotency-Key on the same id (24 h).
      if (moved) {
        const { id: userId, email: sessionEmail } = user;
        const { key, expectedStarts } = move;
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
    if (result !== NOT_FOUND) return send(result);
  }

  // Not theirs under any verified email, or no such booking: deliberately one answer.
  return send(no("BOOKING_NOT_FOUND", 200));
}
