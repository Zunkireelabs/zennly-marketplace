import { describe, expect, it } from "vitest";
import { createBookingAttempt } from "./booking-attempt";

function ids() {
  let n = 0;
  return () => `id-${++n}`;
}

describe("booking attempt: retries never double-book", () => {
  it("reuses the SAME client request id across retries", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    expect(attempt.settle(null)).toEqual({ kind: "retry" }); // no answer
    expect(attempt.key()).toBe(first);
    expect(attempt.key()).toBe(first);
  });

  it("a first silent failure allows exactly one retry; the second is final", () => {
    const attempt = createBookingAttempt(ids());
    expect(attempt.settle(null).kind).toBe("retry");
    expect(attempt.settle(null).kind).toBe("gave-up");
  });

  it("stays given-up: further silent failures never allow more retries", () => {
    const attempt = createBookingAttempt(ids());
    attempt.settle(null);
    attempt.settle(null);
    expect(attempt.settle({ errorCode: "UNREACHABLE" }).kind).toBe("gave-up");
    expect(attempt.settle({ errorCode: "UNEXPECTED_ERROR" }).kind).toBe("gave-up");
  });

  it("UNREACHABLE and UNEXPECTED_ERROR count as no answer, same as a thrown fetch", () => {
    const attempt = createBookingAttempt(ids());
    expect(attempt.settle({ ok: false, errorCode: "UNREACHABLE" }).kind).toBe("retry");
    expect(attempt.settle({ ok: false, errorCode: "UNEXPECTED_ERROR" }).kind).toBe("gave-up");
  });

  it("a definite refusal drops the id so the next try is a fresh request", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    expect(attempt.settle({ ok: false, errorCode: "ROOM_FULL" })).toEqual({ kind: "refused", errorCode: "ROOM_FULL" });
    expect(attempt.key()).not.toBe(first);
  });

  it("a refusal resets the no-answer count (it's a clean slate)", () => {
    const attempt = createBookingAttempt(ids());
    attempt.settle(null); // 1 silent failure
    attempt.settle({ ok: false, errorCode: "ROOM_FULL" }); // refused → check
    attempt.settle({ ok: false, errorCode: "ROOM_FULL" }); // refused again → reset
    expect(attempt.settle(null).kind).toBe("retry"); // first silent failure of a new attempt
  });

  it("IDEMPOTENCY_KEY_CONFLICT is refused AND forces a new id (never retried with the same one)", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    const settled = attempt.settle({ ok: false, errorCode: "IDEMPOTENCY_KEY_CONFLICT" });
    expect(settled.kind).toBe("refused");
    expect(attempt.key()).not.toBe(first);
  });

  it("success returns the booking and keeps the id (a replay of it is the same booking)", () => {
    const attempt = createBookingAttempt(ids());
    const k = attempt.key();
    expect(attempt.settle({ ok: true, booking: { booking_number: "BK-1" } })).toEqual({
      kind: "booked",
      booking: { booking_number: "BK-1" },
    });
    expect(attempt.key()).toBe(k);
  });

  it("ZMKT-82: after booking and leaving Confirm, the next booking gets a new id", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    attempt.settle({ ok: true, booking: {} });
    attempt.release();
    expect(attempt.key()).not.toBe(first);
  });

  it("ZMKT-82: leaving Confirm with nothing booked keeps the id (unanswered, or still in flight)", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    attempt.release(); // request still in flight
    expect(attempt.key()).toBe(first);
    attempt.settle(null);
    attempt.release(); // no answer: the retry must replay, never book twice
    expect(attempt.key()).toBe(first);
    expect(attempt.locked()).toBe(true);
  });

  it("ZMKT-82: a booking that needed a retry is also released", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    attempt.settle(null);
    attempt.settle({ ok: true, booking: {} });
    expect(attempt.key()).toBe(first);
    attempt.release();
    expect(attempt.key()).not.toBe(first);
  });

  it("an unknown error code is a refusal with the code passed through for the safe default", () => {
    const attempt = createBookingAttempt(ids());
    expect(attempt.settle({ ok: false, errorCode: "BRAND_NEW_CODE" })).toEqual({
      kind: "refused",
      errorCode: "BRAND_NEW_CODE",
    });
  });

  it("reset() starts a new booking flow", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    attempt.settle(null);
    attempt.reset();
    expect(attempt.key()).not.toBe(first);
    expect(attempt.settle(null).kind).toBe("retry");
  });
});

describe("booking attempt: inputs lock while the outcome is unknown", () => {
  it("is unlocked before anything is sent", () => {
    expect(createBookingAttempt(ids()).locked()).toBe(false);
  });

  it("locks after a no-answer (the retry state) and stays locked after give-up", () => {
    const attempt = createBookingAttempt(ids());
    expect(attempt.settle(null).kind).toBe("retry");
    expect(attempt.locked()).toBe(true);
    expect(attempt.settle(null).kind).toBe("gave-up");
    expect(attempt.locked()).toBe(true);
  });

  it("stays locked across repeated reads, so the key can't be swapped for changed inputs", () => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    attempt.settle(null);
    expect(attempt.locked()).toBe(true);
    expect(attempt.key()).toBe(first);
  });

  it("a refusal confirmed by the check unlocks (nothing was booked, the customer may change anything)", () => {
    const attempt = createBookingAttempt(ids());
    attempt.settle(null);
    attempt.settle({ ok: false, errorCode: "ROOM_FULL" });
    attempt.settle({ ok: false, errorCode: "ROOM_FULL" });
    expect(attempt.locked()).toBe(false);
  });

  it("a successful replay after a no-answer unlocks and returns the booking", () => {
    const attempt = createBookingAttempt(ids());
    attempt.settle(null);
    expect(attempt.settle({ ok: true, booking: { booking_number: "BK-9" } }).kind).toBe("booked");
    expect(attempt.locked()).toBe(false);
  });

  it("reset() unlocks", () => {
    const attempt = createBookingAttempt(ids());
    attempt.settle(null);
    attempt.reset();
    expect(attempt.locked()).toBe(false);
  });
});

describe("ZMKT-161: after a try with no answer, only a confirmed refusal unlocks", () => {
  /** An attempt whose first send got no answer, so it may have booked. */
  function afterSilence() {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    expect(attempt.settle(null).kind).toBe("retry");
    return { attempt, first };
  }

  it.each(["UNAUTHENTICATED", "BOOKING_UNAVAILABLE", "RETRY", "IDEMPOTENCY_KEY_CONFLICT", "INVALID_PHONE", "BRAND_NEW_CODE"])(
    "%s proves nothing: same id, still locked, given up",
    (errorCode) => {
      const { attempt, first } = afterSilence();
      expect(attempt.settle({ ok: false, errorCode })).toEqual({ kind: "gave-up" });
      expect(attempt.locked()).toBe(true);
      expect(attempt.key()).toBe(first);
    }
  );

  // THERAPIST_CONFLICT is a single booking's refusal, ANY_CAPACITY_FULL a visit's.
  describe.each(["THERAPIST_CONFLICT", "ANY_CAPACITY_FULL"])("%s asks for one check", (errorCode) => {
    function checking() {
      const { attempt, first } = afterSilence();
      expect(attempt.settle({ ok: false, errorCode })).toEqual({ kind: "check" });
      expect(attempt.locked()).toBe(true);
      expect(attempt.key()).toBe(first);
      return { attempt, first };
    }

    it("booked: the first try had gone through", () => {
      const { attempt } = checking();
      expect(attempt.settle({ ok: true, booking: { n: 1 } })).toEqual({ kind: "booked", booking: { n: 1 } });
      expect(attempt.locked()).toBe(false);
    });

    it("refused again: unlocked, and the next try is a fresh request", () => {
      const { attempt, first } = checking();
      expect(attempt.settle({ ok: false, errorCode })).toEqual({ kind: "refused", errorCode });
      expect(attempt.locked()).toBe(false);
      expect(attempt.key()).not.toBe(first);
      // The clean slate includes the check itself.
      attempt.settle(null);
      expect(attempt.settle({ ok: false, errorCode }).kind).toBe("check");
    });

    it.each([null, { ok: false, errorCode: "UNREACHABLE" }, { ok: false, errorCode: "RETRY" }, { ok: false, errorCode: "BRAND_NEW_CODE" }])(
      "no proof in the check's reply (%j): given up, still locked",
      (reply) => {
        const { attempt, first } = checking();
        expect(attempt.settle(reply)).toEqual({ kind: "gave-up" });
        expect(attempt.locked()).toBe(true);
        expect(attempt.key()).toBe(first);
      }
    );
  });

  it("BOOKING_CANCELLED is final at once: the booking was found, and it is cancelled", () => {
    const { attempt, first } = afterSilence();
    expect(attempt.settle({ ok: false, errorCode: "BOOKING_CANCELLED" })).toEqual({ kind: "refused", errorCode: "BOOKING_CANCELLED" });
    expect(attempt.locked()).toBe(false);
    expect(attempt.key()).not.toBe(first);
  });

  it.each(["THERAPIST_CONFLICT", "UNAUTHENTICATED", "RETRY", "BRAND_NEW_CODE"])("%s on a first try is refused at once, as before", (errorCode) => {
    const attempt = createBookingAttempt(ids());
    const first = attempt.key();
    expect(attempt.settle({ ok: false, errorCode })).toEqual({ kind: "refused", errorCode });
    expect(attempt.locked()).toBe(false);
    expect(attempt.key()).not.toBe(first);
  });
});

describe("ZMKT-164: a saved try and a change of account", () => {
  it("resume: the saved id, locked, one more send allowed", () => {
    const attempt = createBookingAttempt(ids());
    attempt.resume("saved-1");
    expect(attempt.locked()).toBe(true);
    expect(attempt.key()).toBe("saved-1");
    expect(attempt.settle(null).kind).toBe("gave-up");
  });

  it("a different account drops the id and the lock; the same one, again or after logout, keeps them", () => {
    const attempt = createBookingAttempt(ids());
    expect(attempt.signedIn("u1")).toBe(false);
    const first = attempt.key();
    attempt.settle(null);
    expect(attempt.signedIn("u1")).toBe(false);
    expect(attempt.key()).toBe(first);
    expect(attempt.signedIn("u2")).toBe(true);
    expect(attempt.locked()).toBe(false);
    expect(attempt.key()).not.toBe(first);
  });
});
