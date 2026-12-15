import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/account/server";
import { isSameOriginJson, noStore } from "@/lib/supabase/api";
import { prisma } from "@/lib/prisma";
import { engineId } from "@/lib/booking/engine-id";
import { getStudioStatus } from "@/lib/booking/studio-status";
import { sendBookingConfirmation } from "@/lib/booking/confirmation-email";
import { bookingErrorMessage } from "@/lib/booking/engine-errors";
import { buildPhone, countryByCode, DEFAULT_COUNTRY, PHONE_ERROR } from "@/lib/auth/normalize";
import { COUNTRIES } from "@/lib/auth/countries";
import { markFirstBooking } from "@/lib/referral/service";

/**
 * Creates a real solo booking at an engine-connected studio, server-side, by calling book-spa's
 * marketplace-create-booking Edge Function (which itself calls public_create_booking,
 * migration-335). Group booking is out of scope here — see docs/booking-migration-plan.md.
 *
 * Security model mirrors studio-history/route.ts: the customer's email is never taken from the
 * request body — it's always the session's own verified email, exactly as book-spa trusts us to
 * only vouch for identities we've actually verified. BOOK_SPA_MARKETPLACE_SECRET lives only on
 * the server; it is never sent to the client and book-spa's service role key never reaches us.
 */

const Body = z.object({
  providerSlug: z.string().min(1).max(200),
  branchId: engineId,
  serviceId: engineId,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  customerName: z.string().min(1).max(200),
  // As typed in the confirm step's box (or a full "+…" number); customerCountry is the picker beside it.
  // The route builds the E.164 number from the pair, so the browser is never trusted to have done it.
  customerPhone: z.string().min(1).max(50),
  customerCountry: z.enum(COUNTRIES.map((c) => c.code) as [string, ...string[]]).optional(),
  specialRequests: z.string().max(2000).nullish(),
  clientRequestId: z.string().uuid(),
  // One named professional, or null / absent for "any professional" (the studio assigns).
  therapistIds: z.array(engineId).max(1).nullish(),
  // True when the booking is for a guest: their phone must never be saved to the booker's profile (ZMKT-73).
  forSomeoneElse: z.boolean().nullish(),
});

const CREATE_TIMEOUT_MS = 10000;

export async function POST(request: NextRequest) {
  if (!isSameOriginJson(request)) return NextResponse.json({ ok: false, errorCode: "FORBIDDEN" }, { status: 403, headers: noStore });

  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, errorCode: "UNAUTHENTICATED" }, { status: 401, headers: noStore });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, errorCode: "INVALID_REQUEST", message: "Missing or invalid booking details." }, { status: 400, headers: noStore });
  }
  const body = parsed.data;

  // One E.164 number for the studio and for the profile. Nothing is sent to bookX if it can't be built.
  const phone = buildPhone(countryByCode(body.customerCountry) ?? DEFAULT_COUNTRY, body.customerPhone);
  if (!phone.ok) {
    return NextResponse.json({ ok: false, errorCode: "INVALID_PHONE", message: PHONE_ERROR[phone.reason] }, { status: 400, headers: noStore });
  }

  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_MARKETPLACE_SECRET;
  if (!prisma || !functionsUrl || !secret) {
    return NextResponse.json(
      { ok: false, errorCode: "SERVER_MISCONFIGURED", message: "Booking is temporarily unavailable." },
      { status: 503, headers: noStore }
    );
  }

  const provider = await prisma.provider.findUnique({
    where: { slug: body.providerSlug },
    select: { engineProviderId: true, name: true },
  });
  const orgSlug = provider?.engineProviderId;
  // getSessionUser() returns the raw Supabase User — gender lives in our own Profile row
  // (prisma/schema.prisma), not on that object, so it needs its own lookup, same as
  // getAuthUser()'s profile read. Shaped to match p_customer_gender with no mapping on purpose.
  // A failed read is not the same as "no profile": it must not lead to a save (ZMKT-74).
  let profileReadFailed = false;
  const profile = await prisma.profile
    .findUnique({ where: { id: user.id }, select: { gender: true, firstName: true } })
    .catch(() => {
      profileReadFailed = true;
      return null;
    });
  if (!orgSlug) {
    return NextResponse.json(
      { ok: false, errorCode: "ORG_NOT_ENABLED", message: "This business isn't connected for online booking." },
      { status: 200, headers: noStore }
    );
  }

  // Only a live studio takes bookings. Checked here as well as on the pages, because a customer
  // can have a booking page open when the studio is switched off. Nothing is sent to bookX.
  const studio = await getStudioStatus(orgSlug);
  if (studio.status !== "live") {
    return NextResponse.json(
      { ok: false, errorCode: studio.status === "error" ? "BOOKING_UNAVAILABLE" : "BOOKING_NOT_LIVE" },
      { status: 200, headers: noStore }
    );
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), CREATE_TIMEOUT_MS);
    const res = await fetch(`${functionsUrl}/marketplace-create-booking`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({
        org_slug: orgSlug,
        branch_id: body.branchId,
        service_id: body.serviceId,
        date: body.date,
        start_time: body.startTime,
        customer: {
          full_name: body.customerName,
          email: user.email ?? null,
          phone: phone.e164,
          gender: profile?.gender ?? null,
        },
        special_requests: body.specialRequests ?? null,
        // No gender-preference picker (availability is always computed with "no-preference").
        gender_preference: null,
        // The professional the customer chose on the Professional step (the first id is primary),
        // or null for "any professional": the studio's system assigns one.
        therapist_ids: body.therapistIds && body.therapistIds.length > 0 ? body.therapistIds : null,
        idempotency_key: body.clientRequestId,
      }),
      signal: controller.signal,
    }).finally(() => clearTimeout(timeout));

    const json: unknown = await res.json().catch(() => null);
    if (!json || typeof json !== "object" || !("success" in json)) {
      return NextResponse.json(
        { ok: false, errorCode: "UNEXPECTED_ERROR", message: "Something went wrong creating the booking." },
        { status: 200, headers: noStore }
      );
    }

    const data = json as { success: boolean; error_code?: string; message?: string; booking?: Record<string, unknown> };
    if (data.success) {
      // ZMKT-93: a repeated request id replays the original booking, which the studio may have cancelled since.
      const status = data.booking?.status;
      if (status === "Cancelled" || status === "No Show") {
        return NextResponse.json(
          { ok: false, errorCode: "BOOKING_CANCELLED", message: bookingErrorMessage("BOOKING_CANCELLED") },
          { status: 200, headers: noStore }
        );
      }
      // A referred friend's first booking earns their referrer a reward. Never allowed to affect the booking.
      await markFirstBooking(prisma, user.id).catch(() => {});
      // ZMKT-73: remember the phone the customer typed, so the next booking is pre-filled. Only for their
      // own booking, only after the studio accepted it, newest replaces oldest. phoneVerifiedAt is never
      // touched, and updateMany never creates a profile row. Skipped when the profile could not be read
      // (ZMKT-74). Never allowed to affect the booking.
      if (!body.forSomeoneElse && !profileReadFailed) {
        await Promise.resolve()
          .then(() => prisma!.profile.updateMany({ where: { id: user.id }, data: { phone: phone.e164, country: phone.country.code } }))
          .catch((err) => console.error("saving booking phone failed:", err instanceof Error ? err.message : err));
      }
      // ZMKT-66: confirmation email. Never awaited and never allowed to affect the booking: the
      // response below goes out first, and any failure is only logged. after() keeps the work alive
      // once the response is sent (it falls back to a plain background call outside a request).
      const sendEmail = () =>
        Promise.resolve()
          .then(() =>
            sendBookingConfirmation({
              to: user.email,
              profileFirstName: profile?.firstName,
              formName: body.customerName,
              studioName: provider?.name,
              branchId: body.branchId,
              clientRequestId: body.clientRequestId,
              booking: data.booking,
            })
          )
          .catch((err) => console.error("booking confirmation email failed:", err instanceof Error ? err.message : err));
      try {
        after(sendEmail);
      } catch {
        void sendEmail();
      }
      return NextResponse.json({ ok: true, booking: data.booking }, { headers: noStore });
    }
    return NextResponse.json(
      { ok: false, errorCode: data.error_code ?? "UNEXPECTED_ERROR", message: data.message },
      { status: 200, headers: noStore }
    );
  } catch {
    return NextResponse.json(
      { ok: false, errorCode: "UNREACHABLE", message: "Could not reach the booking system. Please try again." },
      { status: 200, headers: noStore }
    );
  }
}
