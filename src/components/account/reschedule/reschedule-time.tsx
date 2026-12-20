"use client";

import { formatDuration } from "@/lib/providers";
import { minutesToTime12, timeToMinutes, type SmartTip, type SoloDay } from "@/lib/booking/engine-availability";
import type { EngineTherapist } from "@/lib/booking/engine-data";
import { nextFreeDay } from "@/lib/booking/nearest-times";
import type { RescheduleMode } from "@/lib/booking/reschedule-contract";
import type { BookedRow } from "@/lib/account/reschedule";
import { closedDayMessage, dateLabel } from "@/components/provider/booking-drawer";
import { LockIcon } from "@/components/provider/icons";
import { Notice, primaryButtonClass } from "@/components/booking/ui";
import { SmartTipCard } from "@/components/booking/smart-tip";
import { DayStrip, shortDay, TimeGrid } from "@/components/booking/time-parts";
import { linkButtonClass, PersonCard } from "@/components/booking/visit-parts";
import type { RowPrice } from "@/components/booking/visit";
import { npr } from "./reschedule-parts";

export type RescheduleTimeProps = {
  studioName: string;
  mode: RescheduleMode;
  /** The services as booked: locked, never changed here. */
  rows: BookedRow[];
  /** Full mode, one service, and the studio lets customers choose: the list of people. null = loading / couldn't be read. */
  people: EngineTherapist[] | null;
  canChoosePerson: boolean;
  /** The person the booking has now (null = the studio assigns). */
  currentPersonId: string | null;
  personId: string | null;
  priceOf: (personId: string | null) => RowPrice;
  days: SoloDay[] | null;
  tips: Map<string, SmartTip | null>;
  /** The Smart tip's own rows, named. */
  tipRows: { serviceId: string; name: string; minutes: number; personId: string | null; person: EngineTherapist | null }[];
  /** bookX is being asked about the day shown. */
  checking: boolean;
  failed: boolean;
  minISO: string;
  /** The day the booking is on now. */
  currentISO: string;
  date: string | undefined;
  time: string | undefined;
  /** The day, time and professional picked are the ones the booking has now: nothing to move. */
  noChange: boolean;
  totalMinutes: number;
  studioPhone: string | null;
  /** A time a change just ruled out. */
  lost: { date: string; time: string } | null;
  /** The people list is open (Change was tapped). */
  personOpen: boolean;
  onTogglePerson: () => void;
  onPerson: (personId: string | null) => void;
  onDay: (date: string) => void;
  onTime: (time: string) => void;
  onAcceptTip: () => void;
  onRetry: () => void;
};

/** ZMKT-125 AC1-3: the Time step of a reschedule. Services locked; the day, the time and (mode full) the professional are the choices. */
export function RescheduleTime(p: RescheduleTimeProps) {
  const { days, tips } = p;
  const activeISO = p.date && p.date >= p.minISO ? p.date : p.currentISO >= p.minISO ? p.currentISO : p.minISO;
  const activeDay = days?.find((d) => d.date === activeISO) ?? null;
  const slots = activeDay && !activeDay.isClosed ? activeDay.slots.filter((s) => !s.isPast) : [];
  const fit = slots.find((s) => s.isAvailable) ?? null;
  const chosen = slots.find((s) => s.isAvailable && s.time24 === p.time) ?? null;
  const tip = tips.get(activeISO) ?? null;
  const nextDay = days ? nextFreeDay(days, activeISO) : null;
  const hasFit = (d: SoloDay) => d.slots.some((s) => s.isAvailable);
  const lostLine = !tip && !p.time && p.lost?.date === activeISO && !slots.some((s) => s.isAvailable && s.time24 === p.lost!.time);
  const plural = p.rows.length > 1;
  const names = [...new Set(p.rows.map((r) => r.personName).filter((n): n is string => Boolean(n)))];
  const normal = p.priceOf(null);

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {p.failed && (
        <div className="flex flex-col items-start gap-1">
          <Notice tone="error" role="alert">
            We couldn&apos;t load available times.
          </Notice>
          <button type="button" onClick={p.onRetry} className={linkButtonClass}>
            Try again
          </button>
        </div>
      )}

      <section aria-label={plural ? "Your services" : "Your service"}>
        <h2 className="text-2xl font-semibold">{plural ? "Your services" : "Your service"}</h2>
        <ul className="mt-3 flex flex-col gap-2">
          {p.rows.map((r) => (
            <li key={r.serviceId} className="flex min-h-12 items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-border bg-muted px-3 py-2.5 text-muted-foreground">
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">{r.name}</p>
                <p className="text-xs">
                  {formatDuration([r.minutes])}
                  {r.price !== null && ` · ${npr(r.price)}`}
                </p>
              </div>
              <LockIcon width={16} height={16} className="shrink-0" aria-hidden="true" />
            </li>
          ))}
        </ul>
        <p className="mt-1.5 text-xs text-muted-foreground">{plural ? "Services can’t be changed." : "Service can’t be changed."}</p>
      </section>

      {p.mode === "full" && p.canChoosePerson ? (
        <section aria-label="Professional">
          <div className="flex min-h-12 items-center justify-between gap-3">
            <p className="min-w-0 text-base">
              With <span className="font-semibold">{p.personId ? (p.people?.find((t) => t.id === p.personId)?.name ?? "…") : "Any professional"}</span>
            </p>
            <button type="button" aria-expanded={p.personOpen} onClick={p.onTogglePerson} className={`${linkButtonClass} shrink-0`}>
              Change
            </button>
          </div>
          {p.personOpen && (
            <div className="mt-2">
              {p.people === null ? (
                <p className="text-sm text-muted-foreground">Loading professionals…</p>
              ) : (
                <ul role="radiogroup" aria-label="Professional" className="flex flex-col gap-2">
                  <PersonCard checked={p.personId === null} onClick={() => p.onPerson(null)} title="Any professional" subtitle="The studio will assign someone" />
                  {p.people.map((t) => {
                    const price = p.priceOf(t.id);
                    return (
                      <PersonCard
                        key={t.id}
                        checked={p.personId === t.id}
                        onClick={() => p.onPerson(t.id)}
                        person={t}
                        title={t.name}
                        subtitle={[t.id === p.currentPersonId ? "Current" : null, t.position].filter(Boolean).join(" · ") || null}
                        cost={price === normal ? undefined : price}
                      />
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      ) : p.mode === "date_time_only" ? (
        <section aria-label="Professional">
          <div className="flex min-h-12 items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-border bg-muted px-3 py-2.5 text-muted-foreground">
            <p className="min-w-0">
              With <span className="font-medium text-foreground">{names.length > 0 ? names.join(", ") : "the studio’s choice"}</span>
            </p>
            <LockIcon width={16} height={16} className="shrink-0" aria-hidden="true" />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Online you can only pick a new date and time for this booking. To change who does it, contact {p.studioName}.
          </p>
        </section>
      ) : null}

      <section aria-label="Choose a day">
        <h2 className="text-2xl font-semibold">Choose a day</h2>
        {p.failed ? null : !days ? (
          <p className="mt-4 text-sm text-muted-foreground">Loading days…</p>
        ) : (
          <DayStrip
            days={days}
            activeISO={activeISO}
            currentISO={p.currentISO}
            // A19: "Full" only when nothing fits and no tip would show.
            markFor={(d) => (d.isClosed ? "Closed" : !hasFit(d) && !tips.get(d.date) ? "Full" : null)}
            onChoose={p.onDay}
          />
        )}
      </section>

      <section aria-label="Choose a time">
        <div className="flex items-baseline justify-between">
          <h2 className="text-2xl font-semibold">Choose a time</h2>
          <p className="text-xs text-muted-foreground">{formatDuration([p.totalMinutes])} total</p>
        </div>
        <div className="mt-4 flex flex-col gap-4">
          {p.failed ? null : !days || p.checking ? (
            <Notice>Loading times…</Notice>
          ) : activeDay?.isClosed ? (
            <Notice>{closedDayMessage(activeDay.closedReason, p.studioPhone)}</Notice>
          ) : (
            <>
              {lostLine && <Notice>{minutesToTime12(timeToMinutes(p.lost!.time))} no longer fits. Pick a time.</Notice>}
              {tip && (
                <SmartTipCard
                  rows={p.tipRows}
                  tip={tip}
                  keep={!p.time && p.lost?.date === activeISO && p.lost.time === tip.time24}
                  fit={fit?.time12 ?? null}
                  dayName={shortDay(activeISO)}
                  nextDayName={nextDay && shortDay(nextDay)}
                  onAccept={p.onAcceptTip}
                  onNextDay={() => nextDay && p.onDay(nextDay)}
                />
              )}
              {!fit && !tip && (
                <div className="flex flex-col gap-3">
                  <Notice>
                    <span className="block font-semibold text-foreground">Fully booked on this date</span>
                    {nextDay ? `Next available: ${dateLabel(nextDay)}` : "Try another day."}
                  </Notice>
                  {nextDay && (
                    <button type="button" onClick={() => p.onDay(nextDay)} className={primaryButtonClass}>
                      Go to {shortDay(nextDay)}
                    </button>
                  )}
                </div>
              )}
              {fit && <TimeGrid tall slots={slots} time={p.time} onChoose={p.onTime} />}
            </>
          )}
          <div aria-live="polite">
            {chosen && (
              <p className="rounded-[var(--radius-md)] border border-primary bg-primary/5 px-4 py-3 text-sm font-semibold">
                {dateLabel(activeISO)}, {chosen.time12} – {minutesToTime12(timeToMinutes(chosen.time24) + p.totalMinutes)}
              </p>
            )}
            {chosen && p.noChange && <p className="mt-2 text-sm text-muted-foreground">That’s the time you already have. Pick a different day, time or professional.</p>}
          </div>
        </div>
      </section>

    </div>
  );
}

/** The time the customer has picked, if the day shown still offers it. Shared by the flow and the panel. */
export function chosenSlot(days: SoloDay[] | null, date: string, time: string | undefined) {
  const day = days?.find((d) => d.date === date);
  return day && !day.isClosed ? (day.slots.find((s) => !s.isPast && s.isAvailable && s.time24 === time) ?? null) : null;
}
