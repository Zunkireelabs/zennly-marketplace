/**
 * ZMKT-109 / ZMKT-125: OUR route's contract for a customer moving their own booking.
 * POST /api/booking/reschedule. The screens are built against this and nothing else, so a bookX
 * field rename touches the route (ZMKT-124) only. Owned by the lead; change it with the lead.
 *
 * Every body carries { studio, bookingNumber, action }. Signed out: HTTP 401.
 */

/** "full": date, time and professional. "date_time_only": a combo, a couple, or 2+ staff on one service. */
export type RescheduleMode = "full" | "date_time_only";

type Who = { studio: string; bookingNumber: string };

export type BusyTimesRequest = Who & { action: "busy_times"; branchId: string; startDate: string; endDate: string };
export type BranchBusyRequest = Who & {
  action: "branch_busy";
  branchId: string;
  startDate: string;
  endDate: string;
  serviceId?: string;
  durationMinutes?: number;
};
export type OpenTimesRequest = Who & {
  action: "open_times";
  branchId: string;
  date: string;
  rows: { serviceId: string; therapistId: string | null }[];
  stepMin?: 15 | 30;
};
export type MoveRequest = Who & {
  action: "move";
  /** One uuid per attempt: a retry of the same attempt sends the same key. */
  key: string;
  newDate: string;
  /** "HH:MM" */
  newStart: string;
  /** null = keep the current one (date_time_only) or "any" (full). */
  professionalId: string | null;
  expectedPrice: number;
  /** "YYYY-MM-DDTHH:MM" (Kathmandu), one per open service. */
  expectedStarts: string[];
};
export type RescheduleRequest = BusyTimesRequest | BranchBusyRequest | OpenTimesRequest | MoveRequest;

export type RescheduleCode =
  | "BOOKING_NOT_FOUND"
  | "RESCHEDULE_OFF"
  | "TOO_LATE"
  | "NOT_UPCOMING"
  | "STARTED"
  | "ALREADY_CANCELLED"
  | "LOCKED"
  | "PAID"
  | "MOVE_LIMIT"
  | "DATE_TIME_ONLY"
  | "TIME_GONE"
  /** ZMKT-137: the day, time and professional picked are the ones the booking already has. Nothing was sent to bookX. */
  | "NO_CHANGE"
  /** The date is beyond the studio's booking window (bookX ZNLY-793). */
  | "TOO_FAR_AHEAD"
  | "PRICE_CHANGED"
  | "BOOKING_CHANGED"
  | "IDEMPOTENCY_KEY_CONFLICT"
  | "BAD_INPUT"
  | "RETRY"
  | "RATE_LIMITED"
  | "UNAVAILABLE";

/** The same rows the public readers give (see engine-data.ts), so the same slot code reads them. */
export type ReadReply<T> = { ok: true; data: T };

export type Moved = {
  bookingNumber: string;
  previousBookingNumber: string;
  /** ISO with the studio's offset. */
  start: string;
  end: string;
  /** name is null for an "Any professional" booking (bookX ZNLY-793). */
  professional: { id: string | null; name: string | null };
  services: { name: string; start: string; professional: string | null }[];
  price: { old: number; new: number; changed: boolean };
  movesLeft: number;
  replayed: boolean;
};

export type MoveSuccess = { ok: true; moved: Moved };
export type Refusal = {
  ok: false;
  code: RescheduleCode;
  deadline?: string;
  newPrice?: number;
  oldPrice?: number;
  /** "YYYY-MM-DDTHH:MM", what the booking is now (BOOKING_CHANGED). */
  currentStarts?: string[];
  field?: string;
};
export type MoveReply = MoveSuccess | Refusal;

export const RESCHEDULE_PATH = "/api/booking/reschedule";
