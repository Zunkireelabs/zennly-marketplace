"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useStudioHistory, type ConnectedStudio } from "@/components/account/account-data-provider";
import { CallLink, CancelSheet, type CancelState } from "@/components/account/cancel-sheet";
import { StatusPill } from "@/components/account/status-pill";
import { useAuth } from "@/lib/auth/auth-provider";
import { createCanceller, reasonLine, selfServiceOf, splitAppointments, type Visit } from "@/lib/account/appointments";
import { bookingDetail, formatLookupDate, formatLookupTimeRange, type DetailRow } from "@/lib/account/studio-lookup";

// Outside the component, so a visit's idempotency key outlives leaving and reopening this page.
const cancelVisit = createCanceller();

/**
 * Every visit across every studio: Upcoming soonest first, then Past (which holds cancelled ones)
 * newest first, on the studio's clock. Services booked together are one card — see
 * splitAppointments(). Memberships are grouped by studio instead, because what you hold only means
 * anything attached to who honours it.
 */
export default function AppointmentsPage() {
  const { connectedStudios, results, loading, unreachable, reload } = useStudioHistory();
  const { openLogin } = useAuth();
  const [sheet, setSheet] = useState<{ visit: Visit; studio: ConnectedStudio; state: CancelState } | null>(null);
  // Confirmed cancelled by the server this session: shown so even if the reload is slow or fails.
  const [cancelled, setCancelled] = useState<ReadonlySet<string>>(new Set());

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

  async function confirmCancel() {
    if (!sheet) return;
    const { visit } = sheet;
    const show = (state: CancelState) => setSheet((s) => (s?.visit.key === visit.key ? { ...s, state } : s));
    show("sending");
    const outcome = await cancelVisit(visit);
    if (outcome.kind === "cancelled") {
      setCancelled((set) => new Set([...set, ...visit.active.map((b) => `${visit.slug}:${b.booking_number}`)]));
    }
    if (outcome.kind === "cancelled" || outcome.kind === "refused") reload();
    show(outcome);
  }

  const cards = (visits: Visit[], isUpcoming: boolean) => (
    <ul className="mt-3 flex flex-col gap-3">
      {visits.map((visit) => {
        const studio = connectedStudios.find((s) => s.slug === visit.slug)!;
        return (
          <li key={visit.key}>
            <VisitCard visit={visit} studio={studio} isUpcoming={isUpcoming} onCancel={() => setSheet({ visit, studio, state: "ask" })} />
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

      {sheet && (
        <CancelSheet
          {...sheet} onClose={() => setSheet(null)} onConfirm={confirmCancel}
          onLogIn={() => {
            setSheet(null);
            openLogin();
          }}
        />
      )}
    </section>
  );
}

function VisitCard({ visit, studio, isUpcoming, onCancel }: { visit: Visit; studio: ConnectedStudio; isUpcoming: boolean; onCancel: () => void }) {
  const info = isUpcoming ? selfServiceOf(visit) : null;
  const date = formatLookupDate(visit.rows[0].date);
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
          const time = formatLookupTimeRange(row.start_time, row.end_time);
          return (
            <li key={i} className="py-3 last:pb-0">
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0 font-medium text-foreground">{d.service}</p>
                {!shared && d.status && <StatusPill>{d.status}</StatusPill>}
              </div>
              {time && <p className="mt-0.5 text-sm text-muted-foreground">{time}</p>}
              <Rows rows={d.rows} />
            </li>
          );
        })}
      </ul>

      {info &&
        (info.canCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="mt-4 flex min-h-11 w-full items-center justify-center rounded-[var(--radius-full)] border border-border px-4 text-sm font-semibold transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:w-auto sm:min-w-32"
          >
            Cancel booking
          </button>
        ) : (
          <div className="mt-4 flex flex-col gap-3 border-t border-border pt-3 text-sm">
            <div>
              <p className="font-medium">Contact {studio.name}</p>
              <p className="mt-0.5 text-muted-foreground">{reasonLine(info.reason, info.cutoffHours)}</p>
            </div>
            <CallLink phone={info.phone} />
          </div>
        ))}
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
