"use client";

import { timeToMinutes, type SoloDay, type SoloSlot } from "@/lib/booking/engine-availability";
import { dateLabel } from "@/components/provider/booking-drawer";

/* The day strip and the time grid, shared by the single-service and several-services Time steps. */

const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const parts = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return { weekday: WEEKDAY.format(date), month: MONTH.format(date), day: d };
};

/** "Fri 18". */
export const shortDay = (iso: string) => `${parts(iso).weekday} ${parts(iso).day}`;

export function DayStrip({
  days,
  activeISO,
  markFor,
  onChoose,
  currentISO,
}: {
  days: SoloDay[];
  activeISO: string;
  /** ZMKT-125: the day a booking being moved is on now, outlined. */
  currentISO?: string;
  /** "Closed" or "Full"; null = can be booked. */
  markFor: (day: SoloDay) => "Closed" | "Full" | null;
  onChoose: (date: string) => void;
}) {
  return (
    <ol className="mt-4 flex gap-2 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {days.map((d) => {
        const p = parts(d.date);
        const selected = d.date === activeISO;
        const mark = markFor(d);
        return (
          <li key={d.date} className="shrink-0">
            <button
              type="button"
              aria-pressed={selected}
              aria-label={`${dateLabel(d.date)}${mark ? `, ${mark.toLowerCase()}` : ""}${d.date === currentISO ? ", your booking now" : ""}`}
              onClick={() => onChoose(d.date)}
              className={`flex w-16 flex-col items-center gap-0.5 rounded-[var(--radius-md)] border px-2 py-2.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : mark
                    ? "border-border bg-muted text-muted-foreground"
                    : "border-border bg-card hover:border-foreground/40"
              }${!selected && d.date === currentISO ? " border-foreground" : ""}`}
            >
              <span className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.06em]">{p.weekday}</span>
              <span className="text-lg font-semibold tabular-nums">{p.day}</span>
              <span className="text-[11px]">{mark ?? p.month}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function TimeGrid({
  slots,
  time,
  onChoose,
  tall = false,
}: {
  slots: SoloSlot[];
  /** The chosen "HH:MM". */
  time: string | undefined;
  onChoose: (time: string) => void;
  /** 44px targets (ZMKT-83, A22). */
  tall?: boolean;
}) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
      {slots.map((s) => {
        const active = Boolean(time) && timeToMinutes(time!) === timeToMinutes(s.time24);
        return (
          <button
            key={s.time24}
            type="button"
            disabled={!s.isAvailable}
            aria-pressed={active}
            onClick={() => onChoose(s.time24.slice(0, 5))}
            className={`rounded-[var(--radius-sm)] border px-2 py-2.5 text-sm tabular-nums transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${tall ? "min-h-11 " : ""}${
              active
                ? "border-primary bg-primary text-primary-foreground"
                : s.isAvailable
                  ? "border-border bg-card hover:border-foreground/40"
                  : "cursor-not-allowed border-transparent bg-muted text-muted-foreground/60 line-through"
            }`}
          >
            {s.time12}
          </button>
        );
      })}
    </div>
  );
}
