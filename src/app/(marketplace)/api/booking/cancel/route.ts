import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/account/server";
import { verifiedEmails } from "@/lib/account/verified-emails";
import { isSameOriginJson, noStore } from "@/lib/supabase/api";
import { prisma } from "@/lib/prisma";
import { sendBookingCancellation } from "@/lib/booking/cancellation-email";

/**
 * ZMKT-110: a customer cancels their own booking, through bookX's marketplace-cancel-booking
 * (contract: ZNLY-778). The browser names the studio, the booking and an idempotency key, never an
 * email: bookX decides ownership by email, so we only ever vouch for this customer's verified ones.
 *
 * No live-studio check, on purpose: a studio that has left the marketplace must not trap a booking.
 *
 * Always answers JSON: {ok:true, alreadyCancelled} or {ok:false, errorCode, message, phone, cutoffHours}.
 */

const Body = z.object({
  providerSlug: z.string().min(1).max(200),
  bookingNumber: z.string().min(1).max(100),
  idempotencyKey: z.string().uuid(),
  // ZMKT-113: the start of every service the customer was shown. bookX refuses with BOOKING_CHANGED on any difference.
  expectedStarts: z.array(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d$/)).min(1).max(20).optional(),
});

// One time budget for the whole call: every email and every retry included.
const CANCEL_TIMEOUT_MS = 10000;
const RETRY_WAIT_MS = 300;
// A first try that hangs must leave time for the second.
const FIRST_TRY_MS = 6000;
const MIN_RETRY_MS = 2000;

const MESSAGES = {
  FORBIDDEN: "Please refresh the page and try again.",
  UNAUTHENTICATED: "Please log in to cancel your booking.",
  INVALID_REQUEST: "Something went wrong with this request. Please refresh the page and try again.",
  BOOKING_NOT_FOUND: "We couldn't find this booking. Please contact the studio.",
  UNREACHABLE: "We couldn't reach the booking system, so we don't know if your booking was cancelled. Please try again.",
  RETRY: "We couldn't cancel that just now. Please try again.",
  SERVER_MISCONFIGURED: "Cancelling online is temporarily unavailable. Please contact the studio.",
  UNEXPECTED_ERROR: "Something went wrong, so we don't know if your booking was cancelled. Please try again.",
};

function no(errorCode: keyof typeof MESSAGES, status = 200) {
  return NextResponse.json({ ok: false, errorCode, message: MESSAGES[errorCode], phone: null, cutoffHours: null }, { status, headers: noStore });
}

type Branch = { id?: unknown; name?: unknown; phone?: unknown };
type Reply = {
  success?: unknown;
  already_cancelled?: unknown;
  error_code?: unknown;
  message?: unknown;
  cutoff_hours?: unknown;
  rows?: unknown;
  total?: unknown;
  branch?: Branch | null;
};

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

export async function POST(request: NextRequest) {
  if (!isSameOriginJson(request)) return no("FORBIDDEN", 403);

  // Until the first request to bookX nothing can have been cancelled, so a failure here is a plain "try again".
  let user, body, orgSlug: string | null | undefined, studioName: string | undefined, emails: string[];
  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_SELF_SERVICE_SECRET;
  try {
    user = await getSessionUser();
    if (!user) return no("UNAUTHENTICATED", 401);

    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return no("INVALID_REQUEST", 400);
    body = parsed.data;

    if (!prisma || !functionsUrl || !secret) return no("SERVER_MISCONFIGURED", 503);

    const provider = await prisma.provider.findUnique({
      where: { slug: body.providerSlug },
      select: { engineProviderId: true, name: true },
    });
    orgSlug = provider?.engineProviderId;
    studioName = provider?.name;
    if (!orgSlug) return no("BOOKING_NOT_FOUND");

    emails = await verifiedEmails(user.id, user.email);
  } catch (err) {
    console.error("booking cancel: failed before asking bookX:", err instanceof Error ? err.message : err);
    return no("RETRY");
  }

  const deadline = Date.now() + CANCEL_TIMEOUT_MS;
  /** null = no answer. */
  const ask = async (email: string, limitMs = Infinity): Promise<{ status: number; json: Reply | null } | null> => {
    try {
      const res = await fetch(`${functionsUrl}/marketplace-cancel-booking`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
        body: JSON.stringify({ org_slug: orgSlug, booking_number: body.bookingNumber, email, idempotency_key: body.idempotencyKey, expected_starts: body.expectedStarts }),
        signal: AbortSignal.timeout(Math.min(limitMs, Math.max(0, deadline - Date.now()))),
      });
      const raw = await res.text();
      let json: unknown = null;
      try {
        json = JSON.parse(raw);
      } catch {
        // not JSON: read by status below
      }
      return { status: res.status, json: json && typeof json === "object" ? (json as Reply) : null };
    } catch {
      return null;
    }
  };

  // One email at a time. Only a definite "not found" moves on to the next one.
  for (const email of emails) {
    let answer = await ask(email, FIRST_TRY_MS);
    const lost = () => !answer || answer.status === 502 || answer.status === 504;
    const firstLost = lost();
    // One more try at most, same email and key: bookX replays its first answer for a key.
    if ((answer?.status === 503 && answer.json?.error_code === "RETRY") || (firstLost && deadline - Date.now() >= RETRY_WAIT_MS + MIN_RETRY_MS)) {
      await new Promise((r) => setTimeout(r, RETRY_WAIT_MS));
      answer = await ask(email);
    }
    if (!answer || lost()) return no("UNREACHABLE");

    const { status, json } = answer;
    if (status === 200 && json?.success === true) {
      const alreadyCancelled = json.already_cancelled === true;
      if (json.already_cancelled === false) {
        const { id: userId, email: sessionEmail } = user;
        const key = body.idempotencyKey;
        // Never awaited and never allowed to affect the cancel: the reply goes out first.
        const sendEmail = () =>
          Promise.resolve()
            .then(async () => {
              const profile = await prisma!.profile.findUnique({ where: { id: userId }, select: { firstName: true } }).catch(() => null);
              await sendBookingCancellation({
                to: sessionEmail ?? email,
                onceKey: `${userId}:${key}`,
                profileFirstName: profile?.firstName,
                studioName,
                branchId: text(json.branch?.id),
                branchName: text(json.branch?.name),
                rows: json.rows,
              });
            })
            .catch((err) => console.error("booking cancellation email failed:", err instanceof Error ? err.message : err));
        try {
          after(sendEmail);
        } catch {
          void sendEmail();
        }
      }
      return NextResponse.json({ ok: true, alreadyCancelled }, { headers: noStore });
    }

    const code = text(json?.error_code);
    if (status === 200 && json?.success === false && code) {
      if (code === "BOOKING_NOT_FOUND") continue;
      return NextResponse.json(
        {
          ok: false,
          errorCode: code,
          message: text(json.message) ?? "This booking can't be cancelled online. Please contact the studio.",
          phone: text(json.branch?.phone),
          cutoffHours: typeof json.cutoff_hours === "number" ? json.cutoff_hours : null,
        },
        { headers: noStore }
      );
    }

    if (status === 503 && code === "RETRY") return no("RETRY");
    console.error(`booking cancel: marketplace-cancel-booking answered ${status} ${code ?? "(no code)"}`);
    // 400/401/404/405: our request, secret, studio link or their deploy is wrong. bookX did nothing.
    // Not after a lost first try: that one may have cancelled, and SERVER_MISCONFIGURED tells the customer it didn't.
    if ([400, 401, 404, 405].includes(status) || code === "SERVER_MISCONFIGURED") return no(firstLost ? "UNREACHABLE" : "SERVER_MISCONFIGURED");
    return no("UNEXPECTED_ERROR");
  }

  // Not theirs under any verified email, or no such booking: deliberately one answer.
  return no("BOOKING_NOT_FOUND");
}
