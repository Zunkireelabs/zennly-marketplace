"use client";

import Image from "next/image";
import Link from "next/link";
import { Sheet, SheetHeader } from "@/components/booking/sheet";
import type { ConnectedStudio } from "@/components/account/account-data-provider";
import { reasonLine, selfServiceOf, type CancelOutcome, type Visit } from "@/lib/account/appointments";
import { telHref } from "@/lib/booking/availability";
import { bookUrl } from "@/lib/booking/booking-route";
import { bookingDetail, formatLookupDate, formatLookupTimeRange } from "@/lib/account/studio-lookup";

export type CancelState = "ask" | "sending" | CancelOutcome;

const button =
  "flex min-h-12 items-center justify-center rounded-[var(--radius-full)] px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-60";
const primary = `${button} bg-primary text-primary-foreground hover:bg-primary-hover`;
const destructive = `${button} bg-error text-white hover:opacity-90`;
const outline = `${button} border border-border hover:bg-muted`;

/** Hidden when the studio has no number on file. */
export function CallLink({ phone }: { phone: string | null }) {
  if (!phone) return null;
  return (
    <a
      href={telHref(phone)}
      className="inline-flex min-h-11 w-fit items-center gap-2 rounded-[var(--radius-full)] border border-border px-5 text-sm font-medium transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
    >
      <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
      </svg>
      Call
    </a>
  );
}

export function CancelSheet({
  visit,
  studio,
  state,
  onClose,
  onConfirm,
  onLogIn,
  onBookAgain,
}: {
  visit: Visit;
  studio: ConnectedStudio;
  state: CancelState;
  onClose: () => void;
  onConfirm: () => void;
  onLogIn: () => void;
  onBookAgain: () => void;
}) {
  const info = selfServiceOf(visit);
  const phone = info?.phone ?? null;
  const outcome = typeof state === "string" ? null : state;
  const count = visit.active.length;

  const first = visit.active[0];
  const date = formatLookupDate(first?.date);
  const time = formatLookupTimeRange(first?.start_time);
  const amounts = visit.active.map((r) => r.final_amount);
  const price = amounts.length > 0 && amounts.every((a) => typeof a === "number") ? (amounts as number[]).reduce((a, b) => a + b, 0) : null;
  const services = visit.active.map((r) => bookingDetail(r).service).join(", ");

  const summary = (
    <div className="flex overflow-hidden rounded-[var(--radius-md)] border border-border">
      {studio.image && (
        <div className="relative w-24 shrink-0 bg-muted sm:w-28">
          <Image src={studio.image} alt="" fill sizes="112px" className="object-cover" />
        </div>
      )}
      <div className="min-w-0 flex-1 px-3 py-3">
        <p className="font-semibold">{studio.name}</p>
        {new Set(visit.active.map((r) => r.date)).size > 1 ? (
          <>
            <ul className="mt-1 flex flex-col gap-2 text-sm">
              {visit.active.map((r, i) => {
                const d = bookingDetail(r);
                return (
                  <li key={i} className="break-words">
                    {d.service}
                    <span className="block text-muted-foreground">{d.when}</span>
                  </li>
                );
              })}
            </ul>
            {price !== null && <p className="mt-2 text-sm text-muted-foreground">NPR {price.toLocaleString("en-IN")}</p>}
          </>
        ) : (
          <>
            {date && (
              <p className="mt-0.5 text-sm text-muted-foreground">
                {date}
                {time && ` at ${time}`}
              </p>
            )}
            <p className="mt-0.5 text-sm text-muted-foreground">
              {price !== null && `NPR ${price.toLocaleString("en-IN")} · `}
              {services}
            </p>
          </>
        )}
      </div>
    </div>
  );

  let title = "Are you sure you want to cancel?";
  let body: React.ReactNode;
  let actions: React.ReactNode;

  if (outcome?.kind === "cancelled") {
    title = "Your booking is cancelled";
    const serviceIds = visit.active.map((r) => r.service_id).filter((id): id is string => typeof id === "string" && id !== "");
    body = summary;
    actions = (
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onClose} className={outline}>
          Done
        </button>
        {/* replace: takes over the sheet's own history entry, or Back would stop on Appointments twice. */}
        <Link replace onClick={onBookAgain} href={bookUrl(visit.slug, "services", { branch: info?.branchId ?? undefined, service: serviceIds.join(",") || undefined })} className={primary}>
          Book again
        </Link>
      </div>
    );
  } else if (outcome?.kind === "refused") {
    title = "This booking wasn’t cancelled";
    body = (
      <>
        {/* The summary is the booking as it was when the sheet opened: not true any more once it has changed. */}
        {outcome.code !== "BOOKING_CHANGED" && summary}
        <div role="alert" className="flex flex-col gap-3 text-sm">
          <p>
            {outcome.code === "BOOKING_CHANGED"
              ? "The studio changed this booking, so we didn’t cancel it. Check the new details, then cancel it if you still want to."
              : outcome.code === "BOOKING_NOT_FOUND"
              ? "We couldn’t find a booking of yours that can be cancelled online."
              : outcome.code === "IDEMPOTENCY_KEY_CONFLICT"
                ? "Something went wrong on our side. Go back and try once more."
                : reasonLine(outcome.code, outcome.cutoffHours ?? info?.cutoffHours ?? null)}
          </p>
          <p>Contact {studio.name} if you need help.</p>
          <CallLink phone={outcome.phone ?? phone} />
        </div>
      </>
    );
    actions = (
      <button type="button" onClick={onClose} className={outline}>
        Go back
      </button>
    );
  } else if (outcome?.kind === "signed-out") {
    title = "Please log in again";
    body = (
      <p role="alert" className="text-sm">
        You’ve been logged out. Log in and check this booking before you try again.
      </p>
    );
    actions = (
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onClose} className={outline}>
          Go back
        </button>
        <button type="button" onClick={onLogIn} className={primary}>
          Log in
        </button>
      </div>
    );
  } else {
    const unconfirmed = outcome?.kind === "unconfirmed";
    if (unconfirmed) title = "We couldn’t confirm the cancellation";
    body = (
      <>
        {summary}
        {unconfirmed && (
          <p role="alert" className="text-sm">
            We didn’t hear back, so we don’t know yet if it went through. Try again: it won’t cancel anything twice.
          </p>
        )}
        {count > 1 && (
          <p className="rounded-[var(--radius-md)] bg-muted px-3 py-2.5 text-sm">
            This cancels all {count} services. Only want to remove one? Contact {studio.name}.
          </p>
        )}
        <div className="flex flex-col gap-3 text-sm">
          <p>Not sure, or want a different time? Contact {studio.name} directly</p>
          <CallLink phone={phone} />
        </div>
      </>
    );
    actions = (
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onClose} className={outline}>
          Go back
        </button>
        <button type="button" onClick={onConfirm} disabled={state === "sending"} className={destructive}>
          {state === "sending" ? "Cancelling…" : unconfirmed ? "Try again" : "Yes, cancel"}
        </button>
      </div>
    );
  }

  return (
    <Sheet label={title} onClose={onClose} backDepth={1} className="gap-5 p-5">
      <SheetHeader title={title} onClose={onClose} announce={outcome !== null} />
      {body}
      <div className="flex flex-col pt-1">{actions}</div>
    </Sheet>
  );
}
