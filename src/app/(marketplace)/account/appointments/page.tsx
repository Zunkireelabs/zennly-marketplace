"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useStudioHistory, type ConnectedStudio } from "@/components/account/account-data-provider";
import { CallLink, CancelSheet } from "@/components/account/cancel-sheet";
import { StatusPill } from "@/components/account/status-pill";
import { useAuth } from "@/lib/auth/auth-provider";
import { PAID_BOTH_LINE, createCancelStore, previousBookingNumberOf, reasonLine, rescheduleOf, rescheduleReasonLine, selfServiceOf, splitAppointments, type CancelEntry, type Visit } from "@/lib/account/appointments";
import { moves } from "@/lib/account/reschedule";
import { bookingDetail, formatLookupDate, formatLookupTimeRange, type DetailRow } from "@/lib/account/studio-lookup";

// Outside the component, so a cancel, its answer and its idempotency key outlive leaving and reopening this page.
const cancels = createCancelStore();
const NO_KEYS: string[] = [];

/**
 * Every visit across every studio: Upcoming soonest first, then Past (which holds cancelled ones)
 * newest first, on the studio's clock. Services booked together are one card — see
 * splitAppointments(). Memberships are grouped by studio instead, because what you hold only means
 * anything attached to who honours it.
 */
export default function AppointmentsPage() {
  const { connectedStudios, rescheduleEnabled, results, loading, unreachable, reload } = useStudioHistory();
  const { user, openLogin } = useAuth();
  const userId = user?.id ?? "";
  const { entries, cancelled, changes } = useSyncExternalStore(cancels.subscribe, () => cancels.get(userId), () => cancels.get(userId));
  // The visit whose sheet is open: tapped, or brought back by an answer they haven't seen.
  const [opened, setOpened] = useState<{ userId: string; visit: Visit; studio: ConnectedStudio } | null>(null);
  // A moment between one sheet closing and the next answer appearing, or a double tap on close would dismiss it unread.
  const [quiet, setQuiet] = useState(false);
  useEffect(() => {
    if (!quiet) return;
    const timer = setTimeout(() => setQuiet(false), 500);
    return () => clearTimeout(timer);
  }, [quiet]);
  useEffect(() => {
    if (cancels.takeReload(userId)) reload();
  }, [changes, userId, reload]);
  // Book again leaves with the sheet still open (it takes over the sheet's history entry), so its answer is closed on the way out.
  const bookingAgain = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (bookingAgain.current) cancels.close(userId, bookingAgain.current);
    },
    [userId]
  );

  const { upcoming, past } = useMemo(
    () =>
      splitAppointments(
        connectedStudios.flatMap(({ slug }) => {
          const r = results?.[slug];
          if (!r?.reachable) return [];
          return [{ slug, bookings: r.bookings.map((b) => (cancelled.has(`${slug}:${b.booking_number}`) ? { ...b, status: "cancelled" } : b)) }];
        }),
        new Date()
      ),
    [results, connectedStudios, cancelled]
  );
  const total = upcoming.length + past.length;

  // ZMKT-129: a move whose answer landed after the customer left the reschedule page. Told once: shown for as long as they stay here.
  const left = useSyncExternalStore(moves.subscribe, () => moves.get(userId), () => moves.get(userId));
  const [told, setTold] = useState<{ userId: string; keys: string[] }>({ userId, keys: [] });
  const toldHere = told.userId === userId ? told.keys : NO_KEYS;
  // Behind the same switch as the rest of rescheduling: off, nothing is shown and nothing is marked seen.
  const newlyLeft = rescheduleEnabled ? left.filter((k) => !k.seen && !toldHere.includes(k.key)) : [];
  if (newlyLeft.length > 0) setTold({ userId, keys: [...toldHere, ...newlyLeft.map((k) => k.key)] });
  useEffect(() => {
    if (rescheduleEnabled) moves.tell(userId, reload);
  }, [left, rescheduleEnabled, userId, reload]);
  const notices = rescheduleEnabled ? left.filter((k) => toldHere.includes(k.key)) : [];

  const mine = opened?.userId === userId ? opened : null;
  if (!mine && !quiet) {
    // Held in state once shown, so a second answer landing can't swap the sheet they are reading.
    const due = [...entries.values()].find((e) => e.state !== "sending" && !e.seen);
    const studio = due && connectedStudios.find((s) => s.slug === due.visit.slug);
    if (due && studio) setOpened({ userId, visit: due.visit, studio });
  }
  const sheetKey = mine?.visit.key;
  const entry = sheetKey === undefined ? undefined : entries.get(sheetKey);
  let sheetVisit = entry?.visit ?? mine?.visit;
  if (entry && entry.state !== "sending" && entry.state.kind === "unconfirmed") {
    // Try again sends what the sheet shows, so show the booking as last read, unless nothing is left of it.
    sheetVisit = [...upcoming, ...past].find((v) => v.key === sheetKey && v.active.length > 0) ?? sheetVisit;
  }

  function closeSheet() {
    if (sheetKey !== undefined) cancels.close(userId, sheetKey);
    setOpened(null);
    setQuiet(true);
  }

  const cards = (visits: Visit[], isUpcoming: boolean) => (
    <ul className="mt-3 flex flex-col gap-3">
      {visits.map((visit) => {
        const studio = connectedStudios.find((s) => s.slug === visit.slug)!;
        return (
          <li key={visit.key}>
            <VisitCard
              visit={visit}
              studio={studio}
              isUpcoming={isUpcoming}
              rescheduleEnabled={rescheduleEnabled}
              unconfirmed={isUpcoming && isUnconfirmed(entries.get(visit.key))}
              onCancel={() => setOpened({ userId, visit, studio })}
            />
          </li>
        );
      })}
    </ul>
  );

  const anyUnreachable =
    results !== null && connectedStudios.some((s) => !results[s.slug]?.reachable);

  return (
    <section>
      <h1 className="text-3xl font-semibold leading-tight sm:text-4xl">Appointments</h1>
      <p className="mt-2 text-sm text-muted-foreground">Every visit across the studios you&rsquo;ve booked with.</p>

      {notices.map((k) => {
        const name = connectedStudios.find((s) => s.slug === k.slug)?.name ?? k.studioName;
        const day = formatLookupDate(k.moved.start.slice(0, 10)) ?? k.moved.start.slice(0, 10);
        const at = formatLookupTimeRange(k.moved.start.slice(11, 16)) ?? k.moved.start.slice(11, 16);
        // The list is read again after a move, but may still be the old one: say so, so the old time isn't taken for the truth.
        const stale = upcoming.some((v) => v.slug === k.slug && v.active.some((r) => String(r.booking_number) === k.bookingNumber));
        return (
          <div key={k.key} role="status" className="mt-6 flex flex-col items-start gap-3 rounded-[var(--radius-md)] border border-border bg-muted/60 px-4 py-3 text-sm">
            <p>{`Your booking at ${name} was moved to ${day}, ${at}. New booking number ${k.moved.bookingNumber}.`}</p>
            {stale && <p className="text-muted-foreground">Your appointments may take a moment to show the new time.</p>}
            <button
              type="button"
              onClick={() => moves.dismiss(userId, k.key)}
              className="inline-flex min-h-11 items-center rounded-[var(--radius-full)] border border-border px-5 font-medium transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            >
              Dismiss
            </button>
          </div>
        );
      })}

      {unreachable ? (
        <p className="mt-8 rounded-[var(--radius-md)] border border-border bg-muted/60 px-4 py-3 text-sm text-foreground">
          We couldn&rsquo;t reach the studios just now — your bookings are safe, we simply
          can&rsquo;t read them this moment. Try again shortly.
        </p>
      ) : results === null ? (
        loading ? (
          <p className="mt-8 text-sm text-muted-foreground">Loading your appointments…</p>
        ) : null
      ) : (
        <>
          {/* Partial outage: some studios answered, some didn't. Saying so matters — otherwise a
              customer whose Sami's Brow and Lashes history is missing concludes it was deleted. */}
          {anyUnreachable && total > 0 && (
            <p className="mt-6 text-sm text-muted-foreground">
              Some studios couldn&rsquo;t be reached, so this list may be incomplete.
            </p>
          )}

          {total === 0 ? (
            <div className="mt-8 rounded-[var(--radius-lg)] border border-dashed border-border px-6 py-14 text-center">
              <p className="text-lg font-semibold">No visits yet</p>
              <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                When you book with a studio on Zennly, your appointments will appear here.
              </p>
              <Link
                href="/"
                className="mt-5 inline-block rounded-[var(--radius-md)] bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
              >
                Browse studios
              </Link>
            </div>
          ) : (
            <>
              <h2 className="mt-8 text-lg font-semibold">Upcoming</h2>
              {upcoming.length > 0 ? cards(upcoming, true) : <p className="mt-2 text-sm text-muted-foreground">No upcoming appointments.</p>}
              {past.length > 0 && (
                <>
                  <h2 className="mt-10 text-lg font-semibold">Past</h2>
                  {cards(past, false)}
                </>
              )}
            </>
          )}
        </>
      )}

      {mine && sheetVisit && (
        <CancelSheet
          visit={sheetVisit}
          studio={mine.studio}
          state={entry?.state ?? "ask"}
          onClose={closeSheet}
          onConfirm={() => void cancels.confirm(userId, sheetVisit)}
          onLogIn={() => {
            closeSheet();
            openLogin();
          }}
          onBookAgain={() => {
            bookingAgain.current = sheetVisit.key;
          }}
        />
      )}
    </section>
  );
}

const isUnconfirmed = (entry: CancelEntry | undefined) => entry !== undefined && entry.state !== "sending" && entry.state.kind === "unconfirmed";

function VisitCard({
  visit,
  studio,
  isUpcoming,
  rescheduleEnabled,
  unconfirmed,
  onCancel,
}: {
  visit: Visit;
  studio: ConnectedStudio;
  isUpcoming: boolean;
  rescheduleEnabled: boolean;
  unconfirmed: boolean;
  onCancel: () => void;
}) {
  const info = isUpcoming ? selfServiceOf(visit) : null;
  // ZMKT-123: with the server switch off, nothing about rescheduling is read, so the card is as it was.
  const move = isUpcoming && rescheduleEnabled ? rescheduleOf(visit) : null;
  const canMove = move?.canReschedule === true;
  const showCancel = unconfirmed || info?.canCancel === true;
  let moveReason = move && !canMove ? rescheduleReasonLine(move.reason, move.deadline) : null;
  let cancelReason = info && !showCancel ? reasonLine(info.reason, info.cutoffHours) : null;
  // ZMKT-128: both refused as PAID is one fact, so say it once.
  if (cancelReason && moveReason && info?.reason === "PAID" && move?.reason === "PAID") {
    cancelReason = PAID_BOTH_LINE;
    moveReason = null;
  }
  const cancelClass = `${canMove ? "" : "mt-4 "}flex min-h-11 w-full items-center justify-center rounded-[var(--radius-full)] border border-border px-4 text-sm font-semibold transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:w-auto sm:min-w-32`;
  const cancelButton = (
    <button type="button" onClick={onCancel} className={cancelClass}>
      Cancel booking
    </button>
  );
  // Staff can cancel or move one service, so the first row may be cancelled and rows may be on different days.
  const headDate = (visit.active[0] ?? visit.rows[0]).date;
  const date = formatLookupDate(headDate);
  const statuses = visit.rows.map((r) => bookingDetail(r).status);
  const shared = statuses.every((s) => s === statuses[0]) ? statuses[0] : undefined;

  return (
    <div className="rounded-[var(--radius-md)] border border-border bg-card px-4 pb-4 pt-1">
      <Link href={`/providers/${visit.slug}`} className="flex min-h-11 items-center text-sm text-muted-foreground underline-offset-2 hover:underline">
        {studio.name}
      </Link>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="font-semibold text-foreground">{date ?? "Date to be confirmed"}</p>
        {shared && <StatusPill>{shared}</StatusPill>}
      </div>

      <ul className="divide-y divide-border">
        {visit.rows.map((row, i) => {
          const d = bookingDetail(row);
          const time = row.date === headDate ? formatLookupTimeRange(row.start_time, row.end_time) : d.when;
          return (
            <li key={i} className="py-3 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="min-w-0 font-medium text-foreground">{d.service}</p>
                {!shared && d.status && <StatusPill>{d.status}</StatusPill>}
              </div>
              {time && <p className="mt-0.5 text-sm text-muted-foreground">{time}</p>}
              {previousBookingNumberOf(row) && <p className="mt-1 text-sm text-muted-foreground">Rescheduled · was {previousBookingNumberOf(row)}</p>}
              <Rows rows={d.rows} />
            </li>
          );
        })}
      </ul>

      {unconfirmed && <p className="mt-4 text-sm font-medium">We couldn&rsquo;t confirm your last cancellation.</p>}

      {canMove ? (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <Link
            href={`/account/appointments/reschedule/${encodeURIComponent(move.bookingNumber)}?studio=${encodeURIComponent(visit.slug)}`}
            className="flex min-h-11 w-full items-center justify-center rounded-[var(--radius-full)] bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:w-auto sm:min-w-32"
          >
            Reschedule
          </Link>
          {showCancel && cancelButton}
        </div>
      ) : (
        showCancel && cancelButton
      )}

      {(cancelReason || moveReason) && (
        <div className="mt-4 flex flex-col gap-3 border-t border-border pt-3 text-sm">
          <div>
            <p className="font-medium">Contact {studio.name}</p>
            {cancelReason && <p className="mt-0.5 text-muted-foreground">{cancelReason}</p>}
            {moveReason && <p className="mt-0.5 text-muted-foreground">{moveReason}</p>}
          </div>
          <CallLink phone={info?.phone ?? null} />
        </div>
      )}
    </div>
  );
}

function Rows({ rows }: { rows: DetailRow[] }) {
  if (rows.length === 0) return null;
  return (
    <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="contents">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd className={r.mono ? "font-mono font-semibold tabular-nums text-foreground" : "text-foreground"}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}
