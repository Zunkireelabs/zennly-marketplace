"use client";

import type { EngineTherapist } from "@/lib/booking/engine-data";
import { Price } from "@/components/ui/price";
import { formatDuration } from "@/lib/providers";
import { ChevronRightIcon, UsersIcon } from "@/components/provider/icons";
import { useBookFlow } from "./flow";
import { Avatar, avatarClass, Rating } from "./staff-bits";
import type { RowPrice } from "./visit";

/* ZMKT-83: pieces shared by the several-services screens. */

export const linkButtonClass =
  "inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline";

export function PriceNote() {
  return <p className="mt-1 text-xs text-muted-foreground">Final price may change depending on who the studio assigns.</p>;
}

export function Amount({ value }: { value: RowPrice }) {
  if (value === undefined) return <>…</>;
  if (value === null) return <>Price at studio</>;
  return <Price amount={value} />;
}

/** One choice of who does it. */
export function PersonCard({
  checked,
  onClick,
  person,
  icon,
  title,
  subtitle,
  cost,
  note,
  showRating = false,
  children,
}: {
  checked: boolean;
  onClick: () => void;
  person?: EngineTherapist;
  icon?: React.ReactNode;
  title: string;
  subtitle?: string | null;
  /** Shown only when this person's price differs from the normal one (A13). */
  cost?: RowPrice;
  /** A warning about this person; they can still be picked. */
  note?: string | null;
  showRating?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <li
      data-staff-id={person?.id}
      className={`rounded-[var(--radius-md)] border transition-colors duration-150 ${checked ? "border-primary bg-primary/5" : "border-border bg-card hover:border-foreground/30"}`}
    >
      <button
        type="button"
        role="radio"
        aria-checked={checked}
        onClick={onClick}
        className="flex w-full items-center gap-3 rounded-[var(--radius-md)] p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {person ? (
          <Avatar person={person} />
        ) : (
          <span aria-hidden="true" className={`${avatarClass} h-12 w-12`}>
            {icon ?? <UsersIcon width={22} height={22} />}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{title}</span>
          {subtitle && <span className="mt-0.5 block text-xs text-muted-foreground">{subtitle}</span>}
          {note && <span className="mt-0.5 block text-xs text-error">{note}</span>}
          {showRating && person && person.rating !== null && (
            <span className="mt-1 block">
              <Rating value={person.rating} />
            </span>
          )}
        </span>
        {cost !== undefined && (
          <span className="shrink-0 font-mono text-sm tabular-nums">
            <Amount value={cost} />
          </span>
        )}
      </button>
      {children}
    </li>
  );
}

/** The people for ONE service: "Any professional" and only those who do it (A9). */
export function ServicePeople({ serviceId, onChoose }: { serviceId: string; onChoose: (personId: string | null) => void }) {
  const { visit, staff } = useBookFlow();
  const list = visit.lists[serviceId];
  const current = visit.picks.who[serviceId] ?? null;
  const normal = visit.priceOf(serviceId, null);

  if (list === null) {
    return (
      <div className="flex flex-col items-start gap-1">
        <p role="alert" className="text-sm">We couldn&apos;t load the list of professionals. Check your connection and try again.</p>
        <button type="button" onClick={visit.retry} className={linkButtonClass}>
          Try again
        </button>
      </div>
    );
  }
  if (!list) return <p className="text-sm text-muted-foreground">Loading professionals…</p>;
  return (
    <ul role="radiogroup" aria-label="Professional" className="flex flex-col gap-2">
      <PersonCard checked={current === null} onClick={() => onChoose(null)} title="Any professional" subtitle="The studio will assign someone" />
      {list.map((t) => {
        const price = visit.priceOf(serviceId, t.id);
        return (
          <PersonCard
            key={t.id}
            checked={current === t.id}
            onClick={() => onChoose(t.id)}
            person={t}
            title={t.name}
            subtitle={t.position}
            showRating={staff.ratings}
            cost={price === normal ? undefined : price}
            note={visit.times.busyNote(serviceId, t.id)}
          />
        );
      })}
    </ul>
  );
}

/** Every picked service with who does it; the person opens that service's list (A9, A10). */
export function ServiceRows({ onOpen, className = "" }: { onOpen: (serviceId: string) => void; className?: string }) {
  const { visit } = useBookFlow();
  return (
    <ul className={`flex flex-col gap-2 ${className}`}>
      {visit.rows.map((r) => (
        <li key={r.serviceId} className="rounded-[var(--radius-md)] border border-border bg-card p-4">
          <p className="text-sm font-semibold">{r.name}</p>
          <p className="text-xs text-muted-foreground">{formatDuration([r.minutes])}</p>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`${r.name}: ${r.person?.name ?? "Any professional"}. Change`}
            onClick={() => onOpen(r.serviceId)}
            className="mt-3 inline-flex min-h-11 max-w-full items-center gap-2 rounded-[var(--radius-full)] border border-border py-1 pl-1.5 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {r.person ? (
              <Avatar person={r.person} size="h-8 w-8 text-sm" />
            ) : (
              <span aria-hidden="true" className={`${avatarClass} h-8 w-8`}>
                <UsersIcon width={16} height={16} />
              </span>
            )}
            <span className="truncate">{r.person?.name ?? "Any professional"}</span>
            <ChevronRightIcon width={14} height={14} className="shrink-0 rotate-90" />
          </button>
        </li>
      ))}
    </ul>
  );
}
