/**
 * ZMKT-164: remembers a booking that was sent and has had no answer, across a refresh or a new login,
 * so the next Confirm repeats the SAME request id and bookX replays it instead of booking twice.
 *
 * localStorage (outlives the tab), one note per unanswered booking, 24 hours, no personal details. Every storage call is
 * wrapped: private windows and blocked storage must never break booking.
 */
import type { BookingAttempt, SettledAttempt } from "./booking-attempt";
import { ANY_STAFF, type BookParams } from "./booking-route";
import type { ForWhom } from "./start-booking";

const KEY = "zennly-booking-try";
export const TRY_TTL_MS = 24 * 60 * 60 * 1000;

export type TryChoices = {
  slug: string;
  branch: string | null;
  /** In pick order. */
  services: string[];
  /** As in the URL; null = any or no choice. */
  staff: string | null;
  date: string;
  time: string;
};

/** `forOther`: booked for a guest. Only the yes/no, never their name. */
export type SavedTry = TryChoices & { forOther: boolean; requestId: string; userId: string; savedAt: number };

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** The choices on the Confirm page's URL, or null while one is missing. */
export function tryChoices(slug: string, p: BookParams): TryChoices | null {
  if (!p.service || !p.date || !p.time) return null;
  return {
    slug,
    branch: p.branch ?? null,
    services: p.service.split(","),
    staff: p.staff && p.staff !== ANY_STAFF ? p.staff : null,
    date: p.date,
    time: p.time,
  };
}

const text = (v: unknown) => typeof v === "string" && v.length > 0;
const textOrNull = (v: unknown) => v === null || text(v);

function usable(p: Record<string, unknown> | null, now: number): boolean {
  return (
    !!p &&
    [p.requestId, p.userId, p.slug, p.date, p.time].every(text) &&
    textOrNull(p.branch) &&
    textOrNull(p.staff) &&
    Array.isArray(p.services) &&
    p.services.length > 0 &&
    p.services.every(text) &&
    typeof p.forOther === "boolean" &&
    typeof p.savedAt === "number" &&
    now >= p.savedAt &&
    now - p.savedAt <= TRY_TTL_MS
  );
}

function writeTries(tries: SavedTry[], storage: StorageLike | null): void {
  try {
    if (tries.length) storage?.setItem(KEY, JSON.stringify(tries));
    else storage?.removeItem(KEY);
  } catch {
    // full or blocked: booking works as before, the try just won't survive a refresh
  }
}

/** The good notes. Expired and malformed ones are dropped as they are found. */
function readTries(now: number, storage: StorageLike | null): SavedTry[] {
  let raw: string | null | undefined;
  try {
    raw = storage?.getItem(KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let list: unknown;
  try {
    list = JSON.parse(raw);
  } catch {
    list = null;
  }
  const all = Array.isArray(list) ? list : [];
  const good = all.filter((t) => usable(t, now)) as SavedTry[];
  if (!good.length || good.length !== all.length) writeTries(good, storage);
  return good;
}

export function removeTry(requestId: string, storage: StorageLike | null = defaultStorage(), now: number = Date.now()): void {
  writeTries(readTries(now, storage).filter((t) => t.requestId !== requestId), storage);
}

export function saveTry(
  t: Omit<SavedTry, "savedAt" | "forOther"> & { forOther?: boolean },
  now: number = Date.now(),
  storage: StorageLike | null = defaultStorage()
): void {
  // Field by field, so nothing else (contact details) can ever be written.
  const { requestId, userId, slug, branch, services, staff, date, time } = t;
  const note = { requestId, userId, slug, branch, services, staff, date, time, forOther: Boolean(t.forOther), savedAt: now };
  writeTries([...readTries(now, storage).filter((x) => x.requestId !== requestId), note], storage);
}

/**
 * The newest saved try for exactly these choices, or null. `userId` null (logged out) matches any account's:
 * enough to keep the customer on the page, never enough to send its id.
 */
export function matchingTry(
  choices: TryChoices | null,
  userId: string | null,
  now: number = Date.now(),
  storage: StorageLike | null = defaultStorage()
): SavedTry | null {
  const same = readTries(now, storage).filter(
    (t) =>
      choices !== null &&
      (userId === null || userId === t.userId) &&
      t.slug === choices.slug &&
      t.branch === choices.branch &&
      t.services.join() === choices.services.join() &&
      t.staff === choices.staff &&
      t.date === choices.date &&
      t.time === choices.time
  );
  return same.sort((a, b) => a.savedAt - b.savedAt).at(-1) ?? null;
}

/**
 * What "Booking for" shows. `lockedForOther` null = no unanswered try on the page: the customer's own pick.
 * Otherwise it is who that try was for; a guest's name not typed in this visit is asked for again.
 */
export function shownForWhom(picked: ForWhom, lockedForOther: boolean | null): ForWhom {
  if (lockedForOther === null) return picked;
  if (!lockedForOther) return { kind: "me" };
  return picked.kind === "other" ? picked : { kind: "other", name: "" };
}

type Reply = { ok?: boolean; booking?: unknown; errorCode?: string } | null;

/** The customer left the Confirm screen. Only a booked try is forgotten; an unanswered one stays. */
export function leaveConfirm(attempt: BookingAttempt, storage: StorageLike | null = defaultStorage()): void {
  const booked = attempt.release();
  if (booked) removeTry(booked, storage);
}

/**
 * One press of Confirm: the try is saved before the request leaves, and forgotten at once on a refusal.
 * A booked one is kept until leaveConfirm: a refresh while the Booked screen loads must repeat the same
 * id, not book again. "login" = our server refused the session before bookX was asked, so it says nothing about
 * an earlier send: it is neither a silent try nor a refusal.
 */
export async function sendTry<R extends Reply>(
  attempt: BookingAttempt,
  choices: TryChoices & { forOther?: boolean },
  userId: string,
  send: () => Promise<R>,
  storage: StorageLike | null = defaultStorage()
): Promise<{ reply: R; settled: SettledAttempt | { kind: "login" } }> {
  // This press's own note: nothing below may remove another one.
  const id = attempt.key();
  saveTry({ ...choices, requestId: id, userId }, Date.now(), storage);
  for (;;) {
    const reply = await send();
    if (reply?.errorCode === "UNAUTHENTICATED") {
      if (!attempt.locked()) {
        attempt.reset();
        removeTry(id, storage);
      }
      return { reply, settled: { kind: "login" } };
    }
    const settled = attempt.settle(reply);
    // ZMKT-161: refused after a try with no answer. Ask once more with the same id before believing it.
    if (settled.kind === "check") continue;
    if (settled.kind === "refused") removeTry(id, storage);
    return { reply, settled };
  }
}
