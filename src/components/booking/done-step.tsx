"use client";

import Link from "next/link";
import { bookedWhen, type BookedSummary } from "@/lib/booking/booked-summary";
import { minutesToTime12, timeToMinutes } from "@/lib/booking/engine-availability";
import { cancelLine } from "@/lib/booking/cancel-deadline";
import { CheckIcon, StarIcon } from "@/components/provider/icons";
import { Price } from "@/components/ui/price";
import { formatDuration } from "@/lib/providers";
import { dateLabel, SummaryBlock } from "@/components/provider/booking-drawer";
import { directionsUrl } from "@/lib/directions";
import { studioBranches } from "@/lib/studio-branches";
import { primaryButtonClass } from "./ui";
import { useBookFlow, useStoredBooked } from "./flow";
import { linkButtonClass, PriceNote } from "./visit-parts";

/** The booked screen. What it shows is what the studio's system replied with, never the form. */
export function DoneStep() {
  const { provider, engine, booked: live, studioPhone } = useBookFlow();
  // After a refresh the page's own memory is gone; the reply was kept for this tab.
  const stored = useStoredBooked(provider.slug);
  const booked = live ?? stored;
  // Several outlets: the booked one, with the address and Maps listing its own page shows.
  const branch = engine.selectedBranch;
  // A one-outlet studio's entry has no id.
  const outlet = studioBranches[provider.slug]?.find((b) => (b.id ? b.id === branch?.id : engine.branches.length <= 1));
  const address = outlet?.address ?? (engine.branches.length > 1 ? branch?.address : provider.address);
  const where = address ? (
    <>
      {address}
      <span className="block">
        <a href={outlet?.googleUrl ?? directionsUrl({ name: provider.name, address })} target="_blank" rel="noopener noreferrer" className={linkButtonClass}>
          Get directions
        </a>
      </span>
    </>
  ) : (engine.selectedBranch?.name ?? null);

  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-5 py-6 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-[var(--radius-full)] bg-primary text-primary-foreground">
        <CheckIcon width={26} height={26} strokeWidth={2} />
      </span>
      <div>
        <p className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">All set</p>
        <h1 className="mt-1 text-2xl font-semibold">You&apos;re booked in</h1>
        {booked?.number && (
          <p className="mt-2 font-mono text-sm font-semibold tabular-nums">
            {booked.number.includes(",") ? "Booking numbers" : "Booking number"} {booked.number}
          </p>
        )}
      </div>
      {booked?.lines ? (
        <VisitBooked booked={booked} provider={provider.name} branch={where} />
      ) : booked && (
        <div className="w-full text-left">
          <SummaryBlock
            provider={provider.name}
            services={booked.serviceName ? [booked.serviceName] : []}
            withLabel={booked.withLabel ?? null}
            when={bookedWhen(booked, dateLabel)}
            total={booked.amount}
            minutes={null}
            engineProviderId={provider.engineProviderId}
            branch={where}
          />
          {booked.priceMayChange && <PriceNote />}
        </div>
      )}
      <p className="text-sm text-muted-foreground">{cancelLine(engine.cancelCutoffHours, booked?.date, booked?.startTime, studioPhone)}</p>
      <p className="text-xs text-muted-foreground">The studio has received your booking.</p>
      <Link href={`/providers/${provider.slug}`} className={`${primaryButtonClass} flex items-center justify-center`}>
        Done
      </Link>
    </div>
  );
}

/** ZMKT-87 (B7): each service of a visit, all from the create reply. */
export function VisitBooked({ booked, provider, branch }: { booked: BookedSummary; provider: string; branch: React.ReactNode }) {
  const lines = booked.lines ?? [];
  const when = bookedWhen(booked, dateLabel);
  const minutes = lines.reduce((sum, l) => sum + (l.minutes ?? 0), 0);
  return (
    <div className="w-full rounded-[var(--radius-md)] border border-border p-4 text-left text-sm">
      <p className="flex items-center gap-1.5 font-semibold">
        <StarIcon width={14} height={14} className="text-warning" />
        {provider}
      </p>
      {branch && <p className="mt-0.5 text-muted-foreground">{branch}</p>}
      {when && (
        <p className="mt-0.5 text-muted-foreground">
          {when}
          {booked.endTime ? ` – ${minutesToTime12(timeToMinutes(booked.endTime))}` : ""}
        </p>
      )}
      <ul className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
        {lines.map((l, i) => (
          <li key={i} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block">{[l.startTime && minutesToTime12(timeToMinutes(l.startTime)), l.serviceName].filter(Boolean).join(" · ")}</span>
              <span className="block text-xs text-muted-foreground">
                {[l.minutes && formatDuration([l.minutes]), l.therapistId ? l.who && `with ${l.who}` : "The studio will assign someone"].filter(Boolean).join(" · ")}
              </span>
            </span>
            {l.amount !== null && (
              <span className="shrink-0 font-mono tabular-nums">
                <Price amount={l.amount} />
              </span>
            )}
          </li>
        ))}
      </ul>
      {booked.amount !== null && (
        <>
          <p className="mt-3 flex items-baseline justify-between gap-3 border-t border-border pt-3">
            <span className="text-muted-foreground">Total{minutes > 0 ? ` · ${formatDuration([minutes])}` : ""}</span>
            <span className="font-mono text-base font-semibold tabular-nums">
              <Price amount={booked.amount} />
            </span>
          </p>
          {booked.priceMayChange && <PriceNote />}
        </>
      )}
    </div>
  );
}
