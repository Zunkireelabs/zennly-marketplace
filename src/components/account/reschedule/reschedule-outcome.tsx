"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { CallLink } from "@/components/account/cancel-sheet";
import { CONTACT_STUDIO, refusalLine, type BookedRow, type MoveOutcome } from "@/lib/account/reschedule";
import { formatLookupDate, formatLookupTimeRange } from "@/lib/account/studio-lookup";
import type { Moved } from "@/lib/booking/reschedule-contract";
import { primaryButtonClass } from "@/components/booking/ui";
import { npr, outlineButtonClass } from "./reschedule-parts";

export type Unmoved = Exclude<MoveOutcome, { kind: "moved" }>;

const linkClass = `${outlineButtonClass} min-h-11 w-fit`;

/** "Sat 19 Dec 2026 at 11:30 AM" from a "YYYY-MM-DDTHH:MM…" start. */
const startLine = (iso: string) => `${formatLookupDate(iso.slice(0, 10)) ?? iso.slice(0, 10)} at ${formatLookupTimeRange(iso.slice(11, 16)) ?? iso.slice(11, 16)}`;

/**
 * ZMKT-125 AC6, AC8: what a move that did NOT happen says, and what to do next. Takes focus when it appears, so a screen
 * reader says it at once (same idea as the cancel sheet's announced title). Nothing here ever says it moved.
 * `token` goes up with every answer, so an identical answer twice is read out twice.
 */
export function OutcomeNotice({
  outcome,
  token,
  studioName,
  phone,
  cutoffHours,
  onLogIn,
  onBackToTimes,
}: {
  outcome: Unmoved;
  token: number;
  studioName: string;
  phone: string | null;
  cutoffHours: number | null;
  onLogIn: () => void;
  onBackToTimes: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [token]);

  let title: string;
  let body: React.ReactNode = null;
  let next: React.ReactNode = null;

  if (outcome.kind === "signed-out") {
    title = "Please log in again";
    body = "You’ve been logged out. Log in and check this booking before you try again.";
    next = (
      <button type="button" onClick={onLogIn} className={linkClass}>
        Log in
      </button>
    );
  } else if (outcome.kind === "pending") {
    title = "Your earlier change is still being sent";
    body = "We haven’t sent this new one. Wait a moment, then check Appointments to see where your booking is.";
    next = (
      <Link href="/account/appointments" className={linkClass}>
        Back to appointments
      </Link>
    );
  } else if (outcome.kind === "unconfirmed") {
    title = "We couldn’t confirm the change";
    body = "We didn’t hear back, so we don’t know yet if it went through. Try again: it won’t move your booking twice.";
  } else if (outcome.kind === "again") {
    title =
      outcome.code === "RATE_LIMITED" ? "Too many tries" : outcome.code === "UNAVAILABLE" ? "Rescheduling is unavailable for a moment" : "The studio’s calendar was busy";
    body =
      outcome.code === "RATE_LIMITED"
        ? "Wait a minute, then try again. Your booking has not been changed."
        : outcome.code === "UNAVAILABLE"
          ? "Try again in a moment. Your booking has not been changed."
          : "Nothing was changed. Try again.";
  } else {
    const r = outcome.refusal;
    switch (r.code) {
      case "TIME_GONE":
        title = "That time was just taken";
        body = "Pick another time. Your booking has not been changed.";
        break;
      case "NO_CHANGE":
        title = "That’s the time you already have";
        body = "Pick a different day, time or professional. Your booking has not been changed.";
        break;
      case "PRICE_CHANGED":
        title = "The price changed. Check the new price.";
        body = `The price is now ${r.newPrice !== undefined ? npr(r.newPrice) : "different"}${r.oldPrice !== undefined ? `, not ${npr(r.oldPrice)}` : ""}. Your booking has not been rescheduled yet.`;
        break;
      case "BOOKING_CHANGED":
        title = "The studio changed this booking";
        body = (
          <>
            <p>We didn’t move it. Check the new details, then reschedule it again if you still want to.</p>
            {r.currentStarts && r.currentStarts.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1 font-medium">
                {r.currentStarts.map((s) => (
                  <li key={s}>It is now on {startLine(s)}</li>
                ))}
              </ul>
            )}
          </>
        );
        next = (
          <Link href="/account/appointments" className={linkClass}>
            Back to appointments
          </Link>
        );
        break;
      case "IDEMPOTENCY_KEY_CONFLICT":
      case "BAD_INPUT":
        title = "Something went wrong on our side";
        body = "Go back and try once more.";
        next = (
          <button type="button" onClick={onBackToTimes} className={linkClass}>
            Back to times
          </button>
        );
        break;
      default:
        title = "This booking wasn’t rescheduled";
        body = refusalLine(r.code, cutoffHours);
    }
    if (CONTACT_STUDIO.has(r.code)) {
      next = (
        <div className="flex flex-col items-start gap-3">
          <p>Contact {studioName} if you need help.</p>
          <CallLink phone={phone} />
          <Link href="/account/appointments" className={linkClass}>
            Back to appointments
          </Link>
        </div>
      );
    }
  }

  return (
    <div ref={ref} tabIndex={-1} role="alert" className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-error px-4 py-3 text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
      <div>
        <p className="font-semibold">{title}</p>
        {body && <div className="mt-1">{typeof body === "string" ? <p>{body}</p> : body}</div>}
      </div>
      {next}
    </div>
  );
}

/** ZMKT-125 AC7: the move went through. Focus goes to the heading. */
export function RescheduleDone({
  moved,
  studioName,
  studioImage,
  rows,
  ready,
  syncFailed = false,
  onRetry,
  onDone,
}: {
  moved: Moved;
  studioName: string;
  studioImage: string | null;
  /** The booking as it was before. */
  rows: BookedRow[];
  /** Appointments has the new booking: only then is the way back offered, so it never shows the old card. */
  ready: boolean;
  /** The list could not be re-read: Done stays usable, with one line saying the new time may take a moment. */
  syncFailed?: boolean;
  /** Reads the list again only; never sends another move. */
  onRetry?: () => void;
  onDone: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  const was = rows[0];
  const wasWho = [...new Set(rows.map((r) => r.personName).filter(Boolean))].join(", ");
  const services = moved.services.map((s) => s.name).join(", ");
  const who = moved.professional?.name;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 text-sm">
      <div aria-hidden="true" className="mx-auto mt-4 flex h-16 w-16 items-center justify-center rounded-[var(--radius-full)] bg-primary/10 text-primary">
        <svg width={28} height={28} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </div>
      <h1 ref={title} id="reschedule-title" tabIndex={-1} role="status" className="text-center text-3xl font-semibold leading-tight focus:outline-none">
        Your booking is rescheduled
      </h1>
      <p className="text-center text-muted-foreground">
        Booking number <span className="font-mono font-semibold text-foreground">{moved.bookingNumber}</span>
        {moved.previousBookingNumber && moved.previousBookingNumber !== moved.bookingNumber && (
          <>
            {" "}
            (was <span className="font-mono">{moved.previousBookingNumber}</span>)
          </>
        )}
      </p>
      <div className="flex overflow-hidden rounded-[var(--radius-md)] border border-border">
        {studioImage && (
          <div className="relative w-24 shrink-0 bg-muted">
            <Image src={studioImage} alt="" fill sizes="96px" className="object-cover" />
          </div>
        )}
        <div className="min-w-0 flex-1 px-3 py-3">
          <p className="font-semibold">{studioName}</p>
          <p className="mt-0.5 text-muted-foreground">{startLine(moved.start)}</p>
          <p className="mt-0.5 text-muted-foreground">
            {npr(moved.price.new)} · {services}
            {who && ` with ${who}`}
          </p>
        </div>
      </div>
      <p className="text-muted-foreground">
        Was: {formatLookupDate(was.date) ?? was.date} at {formatLookupTimeRange(was.start) ?? was.start}
        {wasWho && ` with ${wasWho}`}.
        {moved.price.changed && (
          <>
            <br />
            The price was {npr(moved.price.old)}.
          </>
        )}
      </p>
      <p className="rounded-[var(--radius-md)] bg-muted px-4 py-3 text-muted-foreground">You pay at the studio.</p>
      {ready && syncFailed && (
        <p role="status" className="text-center text-muted-foreground">
          Your appointments may take a moment to show the new time.
          {onRetry && (
            <>
              {" "}
              <button type="button" onClick={onRetry} className="underline underline-offset-2">
                Try again
              </button>
            </>
          )}
        </p>
      )}
      <button type="button" onClick={onDone} disabled={!ready} className={primaryButtonClass}>
        {ready ? "Back to appointments" : "Updating your appointments…"}
      </button>
    </div>
  );
}
