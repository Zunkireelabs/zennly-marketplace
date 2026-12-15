"use client";

import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@/lib/providers";
import { earliestMissingStep } from "@/lib/booking/booking-route";
import { chooseFor } from "@/lib/booking/booking-picks";
import { minutesToTime12, timeToMinutes, type SoloDay } from "@/lib/booking/engine-availability";
import { nextFreeDay } from "@/lib/booking/nearest-times";
import { closedDayMessage, dateLabel } from "@/components/provider/booking-drawer";
import { ChevronRightIcon } from "@/components/provider/icons";
import { Notice, primaryButtonClass, StepHeader, SummaryPanel } from "./ui";
import { useBookFlow } from "./flow";
import { Sheet, SheetHeader } from "./sheet";
import { SmartTipCard } from "./smart-tip";
import { DayStrip, shortDay, TimeGrid } from "./time-parts";
import { linkButtonClass, ServicePeople, ServiceRows } from "./visit-parts";

/** ZMKT-83 (A10, A14-A20, A24): a day and one start that fits every picked service back to back. */
export function VisitTimeStep() {
  const { engine, params, branchReady, studioPhone, staff, visit, go } = useBookFlow();
  const { days, tips, minISO, checking } = visit.times;
  const { branchesLoaded, servicesLoaded } = engine;
  const branch = engine.selectedBranch;
  const { rows, picks } = visit;
  // The chip's sheet: every service, or one service's people.
  const [sheet, setSheet] = useState<{ serviceId: string | null } | null>(null);
  // The time a later change ruled out (A20), until a time or day is picked.
  const [lost, setLost] = useState<{ date: string; time: string } | null>(null);
  const visitBox = useRef<HTMLDivElement>(null);
  const justPicked = useRef(false);

  const activeISO = params.date && params.date >= minISO ? params.date : minISO;
  const activeDay = days?.find((d) => d.date === activeISO) ?? null;
  const slots = activeDay && !activeDay.isClosed ? activeDay.slots.filter((s) => !s.isPast) : [];
  const fit = slots.find((s) => s.isAvailable) ?? null;
  const chosen = slots.find((s) => s.isAvailable && s.time24 === params.time) ?? null;
  const tip = tips.get(activeISO) ?? null;

  const dropped = Boolean(days && !checking && params.time && !chosen);
  if (dropped && (lost?.time !== params.time || lost?.date !== activeISO)) setLost({ date: activeISO, time: params.time! });
  useEffect(() => {
    if (dropped) go("time", { ...params, date: activeISO, time: undefined, notice: undefined }, "replace");
  }, [dropped, params, activeISO, go]);

  const notOffered = branchReady && servicesLoaded && picks.ids.some((id) => !engine.services.some((s) => s.id === id));
  useEffect(() => {
    if (!branchesLoaded) return;
    const missing = earliestMissingStep({ branch: params.branch, service: params.service, date: "x", time: "x" });
    if (missing !== "time" && missing !== "confirm") return go(missing, params, "replace");
    // A service this branch doesn't offer: the Services step drops it and says so (A21).
    if (notOffered) return go("services", params, "replace");
    if (branchReady && visit.ready && staff.on && staff.stepShown && !params.staff)
      go("professional", { branch: params.branch, service: params.service, date: params.date }, "replace");
  }, [branchesLoaded, params, go, notOffered, branchReady, visit.ready, staff.on, staff.stepShown]);

  // Sent back because the time went: the times held here are older than that.
  const gone = params.notice === "gone";
  const { refresh } = visit.times;
  useEffect(() => {
    if (gone) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  // A20: on a phone "Your visit" sits under the grid, behind the bottom bar: bring it into view.
  useEffect(() => {
    if (!justPicked.current || !chosen) return;
    justPicked.current = false;
    visitBox.current?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  const choose = (date: string, time?: string, staffValue = params.staff) => {
    if (!branch) return;
    setLost(null);
    justPicked.current = Boolean(time);
    go("time", { branch: branch.id, service: params.service, staff: staffValue, date, time }, "replace");
  };
  const accept = () => {
    if (!tip) return;
    const next = tip.switched.reduce((p, i) => chooseFor(p, p.ids[i], null), picks);
    choose(activeISO, tip.time24, visit.choose(next));
  };
  const next = () =>
    branch && chosen && go("confirm", { branch: branch.id, service: params.service, staff: params.staff, date: activeISO, time: params.time });

  const hasFit = (d: SoloDay) => d.slots.some((s) => s.isAvailable);
  const nextDay = days ? nextFreeDay(days, activeISO) : null;
  const lostLine = !tip && !params.time && lost?.date === activeISO && !slots.some((s) => s.isAvailable && s.time24 === lost.time);
  const failed = visit.failed || visit.times.failed;

  const people = new Set(rows.map((r) => r.personId));
  const chip = people.size > 1 ? "Multiple professionals" : rows[0]?.personId ? (rows[0].person?.name ?? "…") : "Any professional";
  const row = sheet?.serviceId ? rows.find((r) => r.serviceId === sheet.serviceId) : null;
  const closeSheet = () => setSheet(row ? { serviceId: null } : null);
  // Where each row begins: they run back to back in pick order.
  const starts = rows.map((_, i) => rows.slice(0, i).reduce((sum, r) => sum + r.minutes, chosen ? timeToMinutes(chosen.time24) : 0));

  return (
    <div className="flex flex-col gap-8">
      <StepHeader step="time" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-8 pb-24 lg:pb-0">
          {gone && <Notice tone="error">That time is no longer available. Please pick another time.</Notice>}
          {params.notice === "staff" && (
            <Notice tone="error">That professional can&apos;t take this booking. Please pick a time with any available professional.</Notice>
          )}
          {failed && (
            <div className="flex flex-col items-start gap-1">
              <Notice tone="error" role="alert">
                We couldn&apos;t load available times.
              </Notice>
              <button
                type="button"
                onClick={() => {
                  visit.retry();
                  refresh();
                }}
                className={linkButtonClass}
              >
                Try again
              </button>
            </div>
          )}

          {staff.on && staff.stepShown && (
            <div>
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setSheet({ serviceId: null })}
                className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-[var(--radius-full)] border border-border bg-card px-4 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <span className="truncate">{chip}</span>
                <ChevronRightIcon width={14} height={14} className="shrink-0 rotate-90" />
              </button>
            </div>
          )}

          <section aria-label="Choose a day">
            <h2 className="text-2xl font-semibold">Choose a day</h2>
            {failed ? null : !days ? (
              <p className="mt-4 text-sm text-muted-foreground">Loading days…</p>
            ) : (
              <DayStrip
                days={days}
                activeISO={activeISO}
                // A19: "Full" only when nothing fits and no tip would show.
                markFor={(d) => (d.isClosed ? "Closed" : !hasFit(d) && !tips.get(d.date) ? "Full" : null)}
                onChoose={(date) => choose(date)}
              />
            )}
          </section>

          <section aria-label="Choose a time">
            <div className="flex items-baseline justify-between">
              <h2 className="text-2xl font-semibold">Choose a time</h2>
              <p className="text-xs text-muted-foreground">{formatDuration([visit.totalMinutes])} total</p>
            </div>
            <div className="mt-4 flex flex-col gap-4">
              {failed ? null : !days || checking ? (
                <Notice>Loading times…</Notice>
              ) : activeDay?.isClosed ? (
                <Notice>{closedDayMessage(activeDay.closedReason, studioPhone)}</Notice>
              ) : (
                <>
                  {lostLine && <Notice>{minutesToTime12(timeToMinutes(lost!.time))} no longer fits. Pick a time.</Notice>}
                  {tip && (
                    <SmartTipCard
                      rows={rows}
                      tip={tip}
                      keep={!params.time && lost?.date === activeISO && lost.time === tip.time24}
                      fit={fit?.time12 ?? null}
                      dayName={shortDay(activeISO)}
                      nextDayName={nextDay && shortDay(nextDay)}
                      onAccept={accept}
                      onNextDay={() => nextDay && choose(nextDay)}
                    />
                  )}
                  {!fit && !tip && (
                    <div className="flex flex-col gap-3">
                      <Notice>
                        <span className="block font-semibold text-foreground">Fully booked on this date</span>
                        {nextDay ? `Next available: ${dateLabel(nextDay)}` : "Try another day or another professional."}
                      </Notice>
                      {nextDay && (
                        <button type="button" onClick={() => choose(nextDay)} className={primaryButtonClass}>
                          Go to {shortDay(nextDay)}
                        </button>
                      )}
                    </div>
                  )}
                  {fit && <TimeGrid tall slots={slots} time={params.time} onChoose={(time) => choose(activeISO, time)} />}
                </>
              )}
              <div aria-live="polite">
                {chosen && (
                  <div
                    ref={visitBox}
                    className="scroll-mb-[calc(var(--bottom-bar-h)+0.75rem)] rounded-[var(--radius-md)] border border-primary bg-primary/5 px-4 py-3 text-sm lg:scroll-mb-3"
                  >
                    <p className="font-semibold">
                      Your visit, {chosen.time12} – {minutesToTime12(timeToMinutes(chosen.time24) + visit.totalMinutes)}
                    </p>
                    <ul>
                      {rows.map((r, i) => (
                        <li key={r.serviceId} className="mt-1.5 flex gap-3">
                          <span className="min-w-[4.5rem] shrink-0 font-semibold tabular-nums">{minutesToTime12(starts[i])}</span>
                          <span className="min-w-0">
                            {r.name}
                            {staff.on && people.size > 1 && (
                              <span className="block text-xs text-muted-foreground">
                                {r.personId ? `with ${r.person?.name ?? "…"}` : "studio assigns"}
                              </span>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
        <SummaryPanel when={chosen ? `${dateLabel(activeISO)} · ${chosen.time12}` : null} actionLabel="Continue" onAction={next} disabled={!chosen || checking} />
      </div>
      {sheet && (
        <Sheet label={row ? row.name : "Select professional"} onClose={closeSheet} backDepth={row ? 2 : 1} className="px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {/* Keyed so focus moves to the new view's close button. */}
          <div key={row ? row.serviceId : "all"} className="flex flex-col gap-4">
            <SheetHeader title={row ? row.name : "Select professional"} onClose={closeSheet} />
            {row ? (
              <ServicePeople
                serviceId={row.serviceId}
                onChoose={(personId) => {
                  if (branch) go("time", { ...params, staff: visit.choose(chooseFor(picks, row.serviceId, personId)) }, "shallow");
                  setSheet({ serviceId: null });
                }}
              />
            ) : (
              <ServiceRows onOpen={(serviceId) => setSheet({ serviceId })} />
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
