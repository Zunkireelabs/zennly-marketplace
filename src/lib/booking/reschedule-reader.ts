import {
  dateChunks,
  fetchEngineRooms,
  toAvailabilityWindow,
  type AvailabilityReader,
  type EngineBooking,
  type EngineTherapistBusyRow,
} from "./engine-data";
import { RESCHEDULE_PATH, type RescheduleRequest } from "./reschedule-contract";

/** A read that never answers must not leave the Time step loading for ever. */
const READ_TIMEOUT_MS = 8_000;

type Post = (body: RescheduleRequest) => Promise<unknown | null>;

/** One POST to our route. null = no usable answer (offline, a refusal, signed out, a slow reply): unknown must never look free. */
function poster(fetchImpl: typeof fetch): Post {
  return async (body) => {
    try {
      const res = await fetchImpl(RESCHEDULE_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
      const reply = (await res.json().catch(() => null)) as { ok?: boolean; data?: unknown } | null;
      return res.ok && reply?.ok === true ? (reply.data ?? null) : null;
    } catch {
      return null;
    }
  };
}

/** A long range goes in the same fixed chunks the public reads use (bookX cuts a reply at 1,000 rows). Any chunk null: all null. */
async function overChunks<T>(start: string, end: string, one: (from: string, to: string) => Promise<T[] | null>): Promise<T[] | null> {
  const parts = await Promise.all(dateChunks(start, end).map(([from, to]) => one(from, to)));
  return parts.some((p) => p === null) ? null : parts.flat() as T[];
}

const isTime = (t: unknown) => typeof t === "string" && /^\d\d:\d\d$/.test(t);

/**
 * ZMKT-125: the Time step's three busy-time reads, through POST /api/booking/reschedule for one booking. The route
 * leaves that booking's own rows out, so its own times stay free. Same rows as the public reads: the same slot code
 * reads them. Rooms and hours are not about anyone's bookings and stay on the public reads.
 */
export function createRescheduleReader(studio: string, bookingNumber: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): AvailabilityReader {
  const post = poster(fetchImpl);
  return {
    therapistWindow: (_orgSlug, branchId, start, end) =>
      overChunks<EngineTherapistBusyRow>(start, end, async (startDate, endDate) => {
        const rows = await post({ studio, bookingNumber, action: "busy_times", branchId, startDate, endDate });
        return Array.isArray(rows) ? (rows as EngineTherapistBusyRow[]) : null;
      }),

    branchWindow: async (branchId, start, end, { serviceId, durationMinutes } = {}) => {
      const [rooms, rows] = await Promise.all([
        fetchEngineRooms(branchId),
        overChunks<EngineBooking & { source?: string }>(start, end, async (startDate, endDate) => {
          const got = await post({
            studio,
            bookingNumber,
            action: "branch_busy",
            branchId,
            startDate,
            endDate,
            // bookX's rule, as for the public read: both or neither.
            ...(serviceId && durationMinutes ? { serviceId, durationMinutes } : {}),
          });
          return Array.isArray(got) ? (got as (EngineBooking & { source?: string })[]) : null;
        }),
      ]);
      return rooms === null || rows === null ? null : toAvailabilityWindow(rooms, rows);
    },

    openTimes: async (_orgSlug, branchId, date, rows, stepMin) => {
      const got = (await post({
        studio,
        bookingNumber,
        action: "open_times",
        branchId,
        date,
        rows: rows.map((r) => ({ serviceId: r.serviceId, therapistId: r.therapistId })),
        stepMin,
      })) as { times?: unknown } | null;
      return Array.isArray(got?.times) && got.times.every(isTime) ? (got.times as string[]) : null;
    },
  };
}
