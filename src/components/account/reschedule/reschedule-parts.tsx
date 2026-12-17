"use client";

import Link from "next/link";
import { ChevronLeftIcon } from "@/components/provider/icons";
import { primaryButtonClass } from "@/components/booking/ui";

/** "NPR 2,500", as the Appointments page writes it. */
export const npr = (n: number) => `NPR ${n.toLocaleString("en-IN")}`;

export const outlineButtonClass =
  "flex min-h-12 items-center justify-center rounded-[var(--radius-full)] border border-border px-4 text-sm font-semibold transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2";

/** "Step n of 2", the two segments, and Back. The same look as the booking steps' header. */
export function RescheduleHeader({
  step,
  bookingNumber,
  studioName,
  onBack,
  backDisabled = false,
}: {
  step: "time" | "review";
  bookingNumber: string;
  studioName: string;
  onBack: (() => void) | null;
  /** A move is being sent: going back would change the selection under it. */
  backDisabled?: boolean;
}) {
  const index = step === "time" ? 0 : 1;
  const backClass =
    "-ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-full)] transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
  return (
    <div>
      <div className="flex items-center gap-3">
        {onBack ? (
          <button type="button" aria-label="Back" onClick={onBack} disabled={backDisabled} className={`${backClass} disabled:opacity-40`}>
            <ChevronLeftIcon />
          </button>
        ) : (
          <Link href="/account/appointments" aria-label="Back to appointments" className={backClass}>
            <ChevronLeftIcon />
          </Link>
        )}
        <p className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Step {index + 1} of 2</p>
      </div>
      <ol className="mt-4 flex gap-1" aria-label="Reschedule steps">
        {(["Time", "Review"] as const).map((label, i) => (
          <li key={label} className="flex-1">
            <span className={`block h-1 rounded-[var(--radius-full)] ${i <= index ? "bg-primary" : "bg-muted"}`} />
            <span className={`mt-1.5 block text-xs ${i === index ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-sm text-muted-foreground">
        Rescheduling booking <b className="font-semibold text-foreground">{bookingNumber}</b> at {studioName}
      </p>
    </div>
  );
}

/**
 * The booking summary: a card beside the page from `xl` (the account sidebar leaves the main column too narrow before that),
 * a sticky bar with the price and the button below it. Same pieces as the booking pages' SummaryPanel.
 */
export function ReschedulePanel({
  studioName,
  branchLine,
  when,
  lines,
  summary,
  price,
  was,
  actionLabel,
  onAction,
  disabled,
}: {
  studioName: string;
  branchLine: string | null;
  when: string | null;
  lines: { name: string; detail: string; price: number | null }[];
  /** The bar's small line on a phone. */
  summary: string;
  price: number | null;
  /** Said under the price when it changed. */
  was: number | null;
  actionLabel: string;
  onAction: () => void;
  disabled: boolean;
}) {
  const button = (
    <button type="button" onClick={onAction} disabled={disabled} className={primaryButtonClass}>
      {actionLabel}
    </button>
  );
  const changed = was !== null && price !== null && was !== price;
  return (
    <>
      <aside className="hidden xl:block" aria-label="Your booking">
        <div className="sticky top-6 flex flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-5 text-card-foreground shadow-[var(--shadow-floating)]">
          <div>
            <p className="font-semibold">{studioName}</p>
            {branchLine && <p className="mt-0.5 text-sm text-muted-foreground">{branchLine}</p>}
            <p className="mt-1 text-sm text-muted-foreground">{when ?? "No time chosen yet"}</p>
          </div>
          <ul className="flex flex-col gap-3 border-t border-border pt-3 text-sm">
            {lines.map((l) => (
              <li key={l.name} className="flex items-baseline justify-between gap-3">
                <span className="min-w-0">
                  {l.name}
                  <span className="block text-xs text-muted-foreground">{l.detail}</span>
                </span>
                {l.price !== null && <span className="font-mono tabular-nums">{npr(l.price)}</span>}
              </li>
            ))}
          </ul>
          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
            <span className="font-semibold">Total</span>
            <span className="text-right font-mono text-lg font-semibold tabular-nums">
              {price === null ? "Price at studio" : npr(price)}
              {changed && <span className="block font-[family-name:var(--font-outfit)] text-xs font-normal text-muted-foreground">was {npr(was)}</span>}
            </span>
          </div>
          {button}
        </div>
      </aside>
      <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-30 flex min-h-[var(--bottom-bar-h)] items-center justify-between gap-4 border-t border-border bg-background/95 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur xl:hidden">
        <div className="min-w-0">
          <p className="truncate text-xs text-muted-foreground">{summary}</p>
          <p className="font-mono text-lg font-semibold tabular-nums">{price === null ? "Price at studio" : npr(price)}</p>
          {changed && <p className="text-xs text-muted-foreground">was {npr(was)}</p>}
        </div>
        <div className="w-40 shrink-0">{button}</div>
      </div>
    </>
  );
}
