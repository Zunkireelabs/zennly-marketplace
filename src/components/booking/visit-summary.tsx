"use client";

import { BoxSnow } from "@/components/festive/scenes";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { formatDuration } from "@/lib/providers";
import type { BookStep } from "@/lib/booking/booking-route";
import { chooseFor } from "@/lib/booking/booking-picks";
import { minutesToTime12, timeToMinutes } from "@/lib/booking/engine-availability";
import { ChevronRightIcon, StarIcon } from "@/components/provider/icons";
import { Price } from "@/components/ui/price";
import { useBookFlow } from "./flow";
import { Sheet, SheetHeader } from "./sheet";
import { Amount, PriceNote, ServicePeople } from "./visit-parts";

/**
 * ZMKT-83 (A5): the booking so far with several services. One block, used in the side panel from `lg` and in
 * the "Your booking" sheet below it.
 */
function VisitSummary({
  step,
  when,
  inSheet,
  onPerson,
}: {
  step: BookStep;
  when: string | null;
  inSheet: boolean;
  onPerson: (serviceId: string) => void;
}) {
  const { provider, engine, params, visit, staff } = useBookFlow();
  const branch = engine.selectedBranch;
  const people = step !== "services" && staff.on && staff.stepShown;
  // Each row's start: in the sheet once a time is picked; in the side panel on Confirm.
  const start = params.time && (step === "confirm" || (inSheet && step === "time")) ? timeToMinutes(params.time) : null;
  // Where each row begins, counted from the first: they run back to back in pick order.
  const offsets = visit.rows.map((_, i) => visit.rows.slice(0, i).reduce((sum, r) => sum + r.minutes, 0));

  return (
    <div className="text-sm">
      <p className="flex items-center gap-1.5 font-semibold">
        <StarIcon width={14} height={14} className="text-warning" />
        {provider.name}
      </p>
      {branch && <p className="mt-0.5 text-muted-foreground">{[branch.name, branch.address].filter(Boolean).join(" · ")}</p>}
      {when && <p className="mt-1 text-muted-foreground">{when}</p>}
      {visit.rows.length === 0 ? (
        <p className="mt-3 text-muted-foreground">No service selected</p>
      ) : (
        <>
          <ul className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
            {visit.rows.map((r, i) => (
              <li key={r.serviceId} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block">{r.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {start !== null && `${minutesToTime12(start + offsets[i])} · `}
                    {formatDuration([r.minutes])}
                    {/* B4: also where the customer can't choose, Confirm says who. */}
                    {!people && step === "confirm" && " · The studio will assign someone"}
                    {people && (
                      <>
                        {" · "}
                        {r.personId && "with "}
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => onPerson(r.serviceId)}
                          // The pseudo-element gives a 44px tap area without spreading the rows.
                          className="relative font-semibold text-primary underline underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {r.personId ? (r.person?.name ?? "…") : step === "confirm" ? "The studio will assign someone" : "studio assigns"}
                        </button>
                      </>
                    )}
                  </span>
                </span>
                <span className="shrink-0 font-mono tabular-nums">
                  <Amount value={r.price} />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3">
            <span className="text-muted-foreground">Total · {formatDuration([visit.totalMinutes])}</span>
            <span className="font-mono text-base font-semibold tabular-nums">
              <TotalPrice />
            </span>
          </p>
          {step === "confirm" && visit.priceNote && <PriceNote />}
        </>
      )}
    </div>
  );
}

/** "From" when a row's price is unknown: the sum of the known rows (A13). */
function TotalPrice() {
  const { visit } = useBookFlow();
  if (visit.total === null) return <>…</>;
  return (
    <>
      {visit.total.isFrom && "From "}
      <Price amount={visit.total.totalNpr} />
    </>
  );
}

/** The left side of the phone bar, repeated in the sheet's footer so the same spot closes it. */
function SummaryToggle({ open, onClick }: { open: boolean; onClick: () => void }) {
  const { visit } = useBookFlow();
  const n = visit.rows.length;
  return (
    <button
      type="button"
      data-summary-toggle
      aria-haspopup="dialog"
      aria-expanded={open}
      onClick={onClick}
      className="block min-h-11 min-w-0 rounded-[var(--radius-sm)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span className="block truncate text-xs text-muted-foreground">
        {n} {n === 1 ? "service" : "services"} · {formatDuration([visit.totalMinutes])}
      </span>
      <span className="flex items-center gap-2 font-mono text-lg font-semibold tabular-nums">
        <TotalPrice />
        <ChevronRightIcon width={16} height={16} className={`text-primary ${open ? "rotate-90" : "-rotate-90"}`} />
      </span>
    </button>
  );
}

/** The several-services version of the summary card and the phone bar. */
export function VisitPanel({ when, button, note, children }: { when: string | null; button: React.ReactNode; note?: string; children?: React.ReactNode }) {
  const { params, visit, go } = useBookFlow();
  const step = usePathname().split("/").pop() as BookStep;
  // The open sheet: the summary, one service's people, or that list reached from the summary.
  const [sheet, setSheet] = useState<{ summary: boolean; serviceId: string | null } | null>(null);
  const close = () => setSheet((s) => (s?.summary && s.serviceId ? { summary: true, serviceId: null } : null));
  const openPerson = (serviceId: string) => setSheet((s) => ({ summary: Boolean(s), serviceId }));
  const choose = (serviceId: string, personId: string | null) => {
    go(step, { ...params, staff: visit.choose(chooseFor(visit.picks, serviceId, personId)) }, "shallow");
    close();
  };
  const row = sheet?.serviceId ? visit.rows.find((r) => r.serviceId === sheet.serviceId) : null;
  const atMax = step === "services" && visit.rows.length >= visit.max;

  return (
    <>
      <aside className="hidden lg:block" aria-label="Your booking">
        <div className="sticky top-6 flex flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-5 text-card-foreground shadow-[var(--shadow-floating)]">
          <BoxSnow />
          <div className="min-h-[17rem]">
            <div className="rounded-[var(--radius-md)] border border-border p-4">
              <VisitSummary step={step} when={when} inSheet={false} onPerson={openPerson} />
            </div>
          </div>
          {children}
          {button}
        </div>
      </aside>
      <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-30 flex min-h-[var(--bottom-bar-h)] flex-col justify-center border-t border-border bg-background/95 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden">
        <BoxSnow />
        {atMax && <p className="mb-1.5 text-xs font-semibold">Up to {visit.max} services per booking</p>}
        {note && <p className="mb-1.5 text-xs font-semibold">{note}</p>}
        <div className="flex items-center justify-between gap-4">
          {visit.rows.length > 0 ? (
            <SummaryToggle open={Boolean(sheet?.summary)} onClick={() => setSheet({ summary: true, serviceId: null })} />
          ) : (
            <div className="min-w-0">
              <p className="truncate text-xs text-muted-foreground">No service selected</p>
              <p className="font-mono text-lg font-semibold tabular-nums">
                <Price amount={0} />
              </p>
            </div>
          )}
          <div className="w-40 shrink-0">{button}</div>
        </div>
      </div>
      {sheet && (
        <Sheet label={row ? row.name : "Your booking"} onClose={close} backDepth={sheet.summary && row ? 2 : 1} className={`px-5 pt-5 ${row ? "pb-[max(1.25rem,env(safe-area-inset-bottom))]" : ""}`}>
          {/* Keyed so focus moves to the new view's close button. */}
          <div key={row ? row.serviceId : "summary"} className="flex flex-col gap-4">
            <SheetHeader title={row ? row.name : "Your booking"} onClose={close} />
            {row ? (
              <ServicePeople serviceId={row.serviceId} onChoose={(personId) => choose(row.serviceId, personId)} />
            ) : (
              <>
                <VisitSummary step={step} when={when} inSheet onPerson={openPerson} />
                <div className="sticky bottom-0 -mx-5 flex min-h-[var(--bottom-bar-h)] items-center border-t border-border bg-card px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
                  <SummaryToggle open onClick={close} />
                </div>
              </>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
