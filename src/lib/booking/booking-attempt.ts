import { isOutcomeUnknown, provesNotBooked } from "./engine-errors";

/**
 * The retry rules for one booking attempt, kept pure so they can be tested.
 *
 *  - One client request id per attempt, REUSED on every retry. book-spa replays an id it has
 *    already seen instead of creating a second booking, so a retry can never double-book.
 *  - A refusal on a first try (book-spa said no) means nothing was booked: the id is dropped, so the
 *    customer's next try (maybe another time) is a fresh request.
 *  - Booked: the id is kept while the customer is still on the Confirm screen (a second tap there
 *    replays the same booking), and dropped once they leave it, so the next booking is a new one.
 *  - No answer at all (timeout, dropped connection, garbled reply) means the booking may exist.
 *    One retry is allowed (same id). A second silent failure is final: stop, and tell the
 *    customer to phone the studio. No further blind retries.
 *  - ZMKT-161: a refusal AFTER a try with no answer may be about the customer's own booking. A code
 *    that doesn't prove "not booked" counts as another silent try. One that does is checked by one
 *    more send with the same id ("check"), as the first try may still have been saving; only the same
 *    kind of answer again is a refusal. A cancelled booking was found, so that is final at once.
 */
export const MAX_NO_ANSWER_ATTEMPTS = 2;

export type SettledAttempt =
  | { kind: "booked"; booking: unknown }
  | { kind: "refused"; errorCode: string | undefined }
  | { kind: "retry" }
  /** Send the same request with the same id once more now, then settle that reply. */
  | { kind: "check" }
  | { kind: "gave-up" };

export type BookingAttempt = {
  /** The request id to send. Stable across retries until the attempt is refused or reset. */
  key(): string;
  /** Interpret the parsed reply from /api/booking/create (null if it threw or wasn't JSON). */
  settle(reply: { ok?: boolean; booking?: unknown; errorCode?: string } | null): SettledAttempt;
  /**
   * True while an earlier send may have created a booking (after a no-answer retry or give-up).
   * The date, time and service must not change then: a same-id retry replays the ORIGINAL booking,
   * so changed inputs would no longer match what was booked.
   */
  locked(): boolean;
  /** The customer left the Confirm screen: if the last send booked, start over and return its id. Otherwise null. */
  release(): string | null;
  /** Start over (new booking flow). */
  reset(): void;
  /** ZMKT-164: carry on a saved try: the same id, as if one send had had no answer. */
  resume(id: string): void;
  /** ZMKT-164: who is logged in. A different account starts over (true); logging out changes nothing. */
  signedIn(userId: string): boolean;
  /** ZMKT-164: the choices on screen. A lock belongs to the ones that were sent: on others, start over (true). */
  choose(choices: string): boolean;
};

export function createBookingAttempt(newId: () => string = () => crypto.randomUUID()): BookingAttempt {
  let key: string | null = null;
  let noAnswers = 0;
  let checking = false;
  let booked = false;
  let owner: string | null = null;
  let chosen: string | null = null;

  return {
    key() {
      if (!key) key = newId();
      return key;
    },
    settle(reply) {
      if (reply?.ok) {
        noAnswers = 0;
        checking = false;
        booked = true;
        return { kind: "booked", booking: reply.booking };
      }
      const code = reply?.errorCode;
      const afterSilence = noAnswers > 0 && code !== "BOOKING_CANCELLED";
      if (isOutcomeUnknown(code) || (afterSilence && !provesNotBooked(code))) {
        noAnswers += 1;
        checking = false;
        return noAnswers >= MAX_NO_ANSWER_ATTEMPTS ? { kind: "gave-up" } : { kind: "retry" };
      }
      if (afterSilence && !checking) {
        checking = true;
        return { kind: "check" };
      }
      // Definite refusal: nothing was booked, so the next attempt starts clean.
      key = null;
      noAnswers = 0;
      checking = false;
      return { kind: "refused", errorCode: code };
    },
    locked() {
      return noAnswers > 0;
    },
    release() {
      if (!booked) return null;
      const id = this.key();
      this.reset();
      return id;
    },
    reset() {
      key = null;
      noAnswers = 0;
      checking = false;
      booked = false;
    },
    resume(id) {
      this.reset();
      key = id;
      noAnswers = 1;
    },
    signedIn(userId) {
      const changed = owner !== null && owner !== userId;
      if (changed) this.reset();
      owner = userId;
      return changed;
    },
    choose(choices) {
      const changed = noAnswers > 0 && chosen !== null && chosen !== choices;
      if (changed) this.reset();
      chosen = choices;
      return changed;
    },
  };
}
