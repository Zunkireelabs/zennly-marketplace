"use client";

import { minutesToTime12, timeToMinutes, type SmartTip } from "@/lib/booking/engine-availability";
import { primaryButtonClass } from "./ui";
import type { VisitRow } from "./visit";

/** ZMKT-83 (A24): the one-tap tip. A fixed rule, no AI model. Wording approved by Sadin: see the ticket. */

export type TipFacts = {
  /** The current choices, in pick order. */
  rows: Pick<VisitRow, "serviceId" | "name" | "minutes" | "personId" | "person">[];
  tip: SmartTip;
  /** A change just cleared this very time. */
  keep: boolean;
  /** The first start that day that fits the current choices, e.g. "4:00 PM"; null = none. */
  fit: string | null;
  /** The selected day, "Thu 17". */
  dayName: string;
  /** The next day with a time for the current choices, "Fri 18"; null = none. */
  nextDayName: string | null;
};

const first = (row: TipFacts["rows"][number]) => row.person?.name.split(" ")[0] ?? "";

export function tipCopy({ rows, tip, keep, fit, dayName, nextDayName }: TipFacts) {
  const named = rows.filter((r) => r.personId);
  const people = new Set(named.map((r) => r.personId));
  const blocked = new Set(tip.switched.map((i) => rows[i].personId));
  // One person for every service is named; any other mix is "your choices".
  const all = people.size === 1 && named.length === rows.length;
  const forAll = all ? `${first(named[0])} for ${rows.length === 2 ? "both" : `all ${rows.length}`}` : "";
  const kept = named.length - tip.switched.length;
  const at = tip.switched[0];
  const atTime = minutesToTime12(rows.slice(0, at).reduce((sum, r) => sum + r.minutes, timeToMinutes(tip.time24)));

  const reason =
    people.size === 1 && !keep
      ? `${first(named[0])} only has time for ${kept} service${kept > 1 ? "s" : ""} then.`
      : blocked.size > 1
        ? "Not everyone is free then."
        : `${first(rows[at])} is busy ${keep ? `at ${atTime}` : "then"}.`;
  const headline = keep
    ? `Want to keep ${tip.time12}?`
    : fit
      ? `Want to come earlier, at ${tip.time12}?`
      : `No time on ${dayName} ${all ? `with ${forAll}` : "with your choices"}. Want ${tip.time12} like this?`;
  const have = all ? `have ${forAll}` : "keep your choices";
  return {
    headline,
    reason: `${reason} So:`,
    services: rows.map((r, i) => ({
      id: r.serviceId,
      name: r.name,
      who: tip.therapistIds[i] ? `with ${first(r)}` : "the studio picks for you",
      named: Boolean(tip.therapistIds[i]),
    })),
    button: `Yes, choose ${tip.time12}`,
    /** The line under the button: a later time today, or another day, with the choices as they are. */
    last: fit
      ? { kind: "time" as const, before: "Or pick ", bold: fit, after: ` below to ${have}.` }
      : !keep && nextDayName
        ? { kind: "day" as const, before: "Or try ", bold: nextDayName, after: ` to ${have}.` }
        : null,
  };
}

export function SmartTipCard({ onAccept, onNextDay, ...facts }: TipFacts & { onAccept: () => void; onNextDay: () => void }) {
  const copy = tipCopy(facts);
  const last = copy.last;
  const lastClass = "mt-2 block w-full text-center text-[13px] text-muted-foreground";
  return (
    <section aria-label="Smart tip" className="smart-tip px-3.5 py-3 text-sm leading-[1.35]">
      <p className="flex items-center gap-1.5 text-xs font-semibold leading-none text-[#2c5f8f]">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="url(#smart-tip-gradient)" aria-hidden="true">
          <defs>
            <linearGradient id="smart-tip-gradient" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#3fae7c" />
              <stop offset=".5" stopColor="#2bb3c0" />
              <stop offset="1" stopColor="#6d6bf5" />
            </linearGradient>
          </defs>
          <path d="M10 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM18.5 2l.9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9z" />
        </svg>
        Smart tip
      </p>
      <h3 className="mt-1.5 text-balance text-[17px] font-bold leading-[1.3] tracking-[-0.01em]">{copy.headline}</h3>
      <p className="mt-1">{copy.reason}</p>
      <ul className="mt-2 divide-y divide-border rounded-[var(--radius-md)] border border-border bg-card">
        {copy.services.map((s) => (
          <li key={s.id} className="flex min-h-8 flex-wrap items-center justify-between gap-x-2 px-3 py-1 text-[13px]">
            <b className="font-semibold">{s.name}</b>
            <span className={s.named ? "font-semibold" : "text-muted-foreground"}>{s.who}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onAccept} className={`${primaryButtonClass} mt-2`}>
        {copy.button}
      </button>
      {last?.kind === "time" && (
        <p className={lastClass}>
          {last.before}
          <b className="font-semibold">{last.bold}</b>
          {last.after}
        </p>
      )}
      {last?.kind === "day" && (
        // The pseudo-element gives a 44px tap area without making the card taller.
        <button
          type="button"
          onClick={onNextDay}
          className={`${lastClass} relative after:absolute after:inset-x-0 after:-bottom-5 after:-top-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
        >
          {last.before}
          <b className="font-semibold underline underline-offset-[3px]">{last.bold}</b>
          {last.after}
        </button>
      )}
    </section>
  );
}
