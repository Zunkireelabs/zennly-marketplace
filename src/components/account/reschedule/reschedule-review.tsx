"use client";

import type { BookedRow } from "@/lib/account/reschedule";
import { formatLookupDate, formatLookupTimeRange } from "@/lib/account/studio-lookup";
import { npr } from "./reschedule-parts";

export type ReviewProps = {
  studioName: string;
  rows: BookedRow[];
  /** The new day and start, "YYYY-MM-DD" and "HH:MM". */
  newDate: string;
  newTime: string;
  /** What each service's professional will be, in the order of `rows`. null = the studio assigns. */
  newPeople: (string | null)[];
  /** Full mode, one service: the "With" row. null: no professional row (the studio has no choice, or nobody is named). */
  oldTotal: number;
  /** null = the new professional's price couldn't be read. */
  newTotal: number | null;
  /** A booking's price depends on who the studio assigns ("Any" on a staff-priced service). */
  priceMayChange: boolean;
  /** The price the route just refused with: shown in the callout, and the one sent next. */
  priceRefused: { oldPrice: number | null } | null;
  /** The new time is inside the studio's reschedule cut-off: this will be the last online move. */
  insideCutoff: { hours: number } | null;
  /** This move uses the last one the customer has. */
  lastMove: boolean;
  cutoffHours: number | null;
};

const cell = "grid grid-cols-[4rem_minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-2 px-3 py-2.5 text-sm sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1.1fr)]";
// Two services: the label is a service name, so it gets room (and breaks long words) on a phone too.
const wideCell = "grid grid-cols-[6rem_minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-2 px-3 py-2.5 text-sm";

function Line({ label, was, now, changed, mono = false, wide = false }: { label: string; was: string; now: string; changed: boolean; mono?: boolean; wide?: boolean }) {
  return (
    <div role="row" className={`${wide ? wideCell : cell} border-t border-border`}>
      <span role="rowheader" className="min-w-0 break-words text-muted-foreground">
        {label}
      </span>
      <span role="cell" className={`${mono ? "font-mono text-[13px] font-semibold tabular-nums" : ""} text-muted-foreground`}>
        {was}
      </span>
      <span
        role="cell"
        className={`${mono ? "font-mono text-[13px] tabular-nums" : ""} font-semibold ${changed ? "-my-1 -mx-2 rounded-[var(--radius-sm)] bg-primary/10 px-2 py-1 text-primary-hover" : ""}`}
      >
        {now}
      </span>
    </div>
  );
}

/** ZMKT-125 AC4: Was / Now, the price in plain words, and the two warnings. */
export function RescheduleReview(p: ReviewProps) {
  const first = p.rows[0];
  const wasDate = formatLookupDate(first.date) ?? first.date;
  const nowDate = formatLookupDate(p.newDate) ?? p.newDate;
  const wasTime = formatLookupTimeRange(first.start) ?? first.start;
  const nowTime = formatLookupTimeRange(p.newTime) ?? p.newTime;
  const delta = p.newTotal === null ? 0 : p.newTotal - p.oldTotal;
  const multi = p.rows.length > 1;
  const who = (name: string | null) => name ?? "Any professional";
  const wasWho = (r: BookedRow) => r.personName ?? "Studio assigns";
  const newWho = (i: number) => (p.newPeople[i] === undefined ? wasWho(p.rows[i]) : who(p.newPeople[i]));
  const whoChanged = p.rows.some((r, i) => newWho(i) !== wasWho(r));
  const name0 = p.newPeople[0] ?? "The studio";

  return (
    <div className="flex flex-col gap-5">
      <h2 id="reschedule-review-title" tabIndex={-1} className="text-2xl font-semibold focus:outline-none">
        Reschedule your booking
      </h2>
      <div role="table" aria-label="Your booking, before and after" className="overflow-hidden rounded-[var(--radius-md)] border border-border">
        <div role="row" className={`${cell} bg-muted py-1.5 font-[family-name:var(--font-inter)] text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground`}>
          {/* Hidden from the eye but still a grid item: sr-only is position:absolute, which would drop it out of the grid and slide Was/Now one column left. */}
          <span role="columnheader" className="overflow-hidden [clip-path:inset(50%)]">
            Detail
          </span>
          <span role="columnheader">Was</span>
          <span role="columnheader">Now</span>
        </div>
        <Line label="Date" was={wasDate} now={nowDate} changed={first.date !== p.newDate} />
        <Line label="Time" was={wasTime} now={nowTime} changed={first.start !== p.newTime} />
        {multi ? (
          <>
            <div role="row" className="border-t border-border bg-muted px-3 py-1.5 font-[family-name:var(--font-inter)] text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              <span role="columnheader">Professional</span>
            </div>
            {p.rows.map((r, i) => (
              <Line wide key={r.serviceId} label={r.name} was={wasWho(r)} now={newWho(i)} changed={newWho(i) !== wasWho(r)} />
            ))}
          </>
        ) : (
          <Line label="With" was={wasWho(first)} now={newWho(0)} changed={whoChanged} />
        )}
        <Line label="Price" was={npr(p.oldTotal)} now={p.newTotal === null ? "Not known yet" : npr(p.newTotal)} changed={delta !== 0} mono />
      </div>

      {p.priceMayChange && <p className="-mt-2 text-xs text-muted-foreground">Final price may change depending on who the studio assigns.</p>}
      {p.newTotal === null && <p className="-mt-2 text-sm text-muted-foreground">We couldn’t read this professional’s price. We’ll check it when you confirm, and tell you if it’s different.</p>}
      {p.newTotal !== null && delta === 0 && !p.priceMayChange && !p.priceRefused && <p className="-mt-2 text-sm text-muted-foreground">The price stays the same.</p>}

      {p.newTotal !== null && delta !== 0 && !p.priceRefused && (
        <div
          className={`rounded-[var(--radius-md)] border px-4 py-3 text-sm leading-5 ${delta > 0 ? "border-warning/40 bg-warning/10 text-foreground" : "border-primary/30 bg-primary/10 text-foreground"}`}
        >
          <p className="font-semibold">{delta > 0 ? `The price goes up by ${npr(delta)}.` : `The price goes down by ${npr(-delta)}.`}</p>
          <p className="mt-1">
            {multi || !p.newPeople[0] ? "" : `${name0} charges ${npr(p.newTotal)} for ${first.name}. `}You pay {npr(p.newTotal)} at the studio.
          </p>
        </div>
      )}

      {p.insideCutoff && (
        <div className="flex gap-3 rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 px-4 py-3 text-sm leading-5">
          <div>
            <p className="font-semibold">You won&rsquo;t be able to reschedule this online again after confirming.</p>
            <p className="mt-1">
              The new time is less than {p.insideCutoff.hours} {p.insideCutoff.hours === 1 ? "hour" : "hours"} away. To reschedule again, contact {p.studioName}.
            </p>
          </div>
        </div>
      )}
      {p.lastMove && (
        <div className="rounded-[var(--radius-md)] border border-warning/40 bg-warning/10 px-4 py-3 text-sm leading-5">
          <p className="font-semibold">This is the last time you can reschedule this booking online.</p>
          <p className="mt-1">After this, contact {p.studioName} to change it again.</p>
        </div>
      )}

      <p className="rounded-[var(--radius-md)] bg-muted px-4 py-3 text-sm text-muted-foreground">
        You pay at the studio.
        {p.cutoffHours ? ` You can reschedule online up to ${p.cutoffHours} ${p.cutoffHours === 1 ? "hour" : "hours"} before.` : ""}
      </p>
    </div>
  );
}
