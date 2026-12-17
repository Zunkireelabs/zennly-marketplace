"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useStudioHistory } from "@/components/account/account-data-provider";
import { CallLink } from "@/components/account/cancel-sheet";
import { primaryButtonClass } from "@/components/booking/ui";
import { useVisitTimes } from "@/components/booking/visit-times";
import { bookedRows, bookedTotal, findVisit, refusalLine, rescheduleInfoOf, startsOf, type BookedRow, type RescheduleInfo } from "@/lib/account/reschedule";
import type { Visit } from "@/lib/account/appointments";
import type { Provider } from "@/lib/providers";
import { dateLabel } from "@/components/provider/booking-drawer";
import { minutesToTime12, timeToMinutes } from "@/lib/booking/engine-availability";
import {
  fetchEnginePersonPrice,
  fetchEngineStaffByService,
  fetchEngineTieredServiceIds,
  type EngineTherapist,
} from "@/lib/booking/engine-data";
import { needsPersonPrice, rowPrice, type PricedService } from "@/lib/booking/engine-price";
import { seedFor, type EngineSeed } from "@/lib/booking/engine-shapes";
import { createRescheduleReader } from "@/lib/booking/reschedule-reader";
import { useEngineBooking } from "@/lib/booking/use-engine-booking";
import { chosenSlot, RescheduleTime } from "./reschedule-time";
import { outlineButtonClass, RescheduleHeader, ReschedulePanel } from "./reschedule-parts";

/** A calm full-width message with the way back. */
function Calm({ title, children, phone }: { title: string; children?: React.ReactNode; phone?: string | null }) {
  return (
    <section aria-labelledby="reschedule-title">
      <h1 id="reschedule-title" className="text-3xl font-semibold leading-tight sm:text-4xl">
        {title}
      </h1>
      <div role="status" className="mt-6 flex flex-col items-start gap-4 rounded-[var(--radius-lg)] border border-border bg-muted/40 px-5 py-6 text-sm">
        {children}
        {phone !== undefined && <CallLink phone={phone} />}
        <Link href="/account/appointments" className={`${outlineButtonClass} min-h-11`}>
          Back to appointments
        </Link>
      </div>
    </section>
  );
}

/**
 * ZMKT-125 (ZMKT-109 R3): the reschedule screens. Finds the booking in the account's studio history, then runs the
 * Time and Review steps against our own route (POST /api/booking/reschedule), never the public busy-time reads.
 */
export function RescheduleFlow({ slug, bookingNumber, provider, seed }: { slug: string; bookingNumber: string; provider: Provider | null; seed: EngineSeed | null }) {
  const { results, reload } = useStudioHistory();
  const found = useMemo(() => (results ? findVisit(results[slug], slug, bookingNumber, new Date()) : undefined), [results, slug, bookingNumber]);
  // Once the booking is in hand it is kept: a move makes the number we were asked for disappear from the list.
  const [kept, setKept] = useState<{ visit: Visit; upcoming: boolean } | null>(null);
  if (!kept && found) setKept(found);
  const at = kept ?? found;

  if (!provider) return <Calm title="We couldn’t find that studio">This link doesn’t point to a studio you can reschedule with.</Calm>;
  if (results === null || (results !== undefined && at === undefined)) return <p className="text-sm text-muted-foreground">Loading your booking…</p>;
  if (!at) {
    const unreachable = !results?.[slug]?.reachable;
    return (
      <Calm title={unreachable ? "We couldn’t check your booking" : "We couldn’t find that booking"}>
        <p>
          {unreachable
            ? "We couldn’t reach the studio just now. Your booking is safe; try again in a moment."
            : "It may already have been moved or cancelled. Check your appointments for the latest."}
        </p>
      </Calm>
    );
  }

  const info = rescheduleInfoOf(at.visit);
  const allowed = at.upcoming && info.allowed && info.branchId !== null && startsOf(at.visit) !== undefined;
  if (!allowed) {
    return (
      <Calm title="This booking can’t be rescheduled online" phone={info.phone}>
        <p>{refusalLine(at.upcoming ? info.reason : "NOT_UPCOMING", info.cutoffHours)}</p>
        <p>Contact {provider.name} if you need to change it.</p>
      </Calm>
    );
  }
  return <RescheduleBooking provider={provider} seed={seed} slug={slug} bookingNumber={bookingNumber} visit={at.visit} info={info} onChanged={reload} />;
}

type Choice = { date: string | undefined; time: string | undefined; personId: string | null };

function RescheduleBooking({
  provider,
  seed,
  slug,
  bookingNumber,
  visit,
  info,
}: {
  provider: Provider;
  seed: EngineSeed | null;
  slug: string;
  bookingNumber: string;
  visit: Visit;
  info: RescheduleInfo;
  onChanged: () => void;
}) {
  const branchId = info.branchId!;
  const orgSlug = provider.engineProviderId!;
  const rows = useMemo(() => bookedRows(visit), [visit]);
  const single = rows.length === 1;
  const current = rows[0];

  // The studio's own settings, branches and services: public reads, nothing about anyone's bookings. Availability is
  // not read here (no service given): the reader below does it.
  const usableSeed = useMemo(() => seedFor(seed, branchId), [seed, branchId]);
  const engine = useEngineBooking(provider, true, true, usableSeed, branchId, null);
  const { branches, branchesLoaded, selectedBranch, pickBranch } = engine;
  useEffect(() => {
    if (!branchesLoaded || selectedBranch?.id === branchId) return;
    const b = branches.find((x) => x.id === branchId);
    if (b) pickBranch(b);
  }, [branchesLoaded, branches, branchId, selectedBranch, pickBranch]);
  const branchReady = selectedBranch?.id === branchId;

  const reader = useMemo(() => createRescheduleReader(slug, bookingNumber), [slug, bookingNumber]);

  // Who can do each service. Not an availability read: bookX's own list of people.
  const [lists, setLists] = useState<Record<string, EngineTherapist[] | null>>({});
  const [listTick, setListTick] = useState(0);
  const serviceKey = rows.map((r) => r.serviceId).join(",");
  const { orgLoaded, showStaffSelection } = engine;
  useEffect(() => {
    if (!orgLoaded || !branchReady) return;
    let cancelled = false;
    fetchEngineStaffByService(orgSlug, branchId, serviceKey.split(","), !showStaffSelection).then((got) => !cancelled && setLists(got));
    return () => {
      cancelled = true;
    };
  }, [orgLoaded, branchReady, orgSlug, branchId, serviceKey, showStaffSelection, listTick]);

  const canChoosePerson = info.mode === "full" && single && showStaffSelection;
  const [choice, setChoice] = useState<Choice>({ date: undefined, time: undefined, personId: current.personId });
  const step = "time" as const;

  const timesRows = rows.map((r) => ({ serviceId: r.serviceId, minutes: r.minutes, personId: single && info.mode === "full" ? choice.personId : r.personId }));
  const times = useVisitTimes({
    engine,
    orgSlug,
    on: true,
    branchReady,
    rows: timesRows,
    lists,
    date: choice.date,
    time: choice.time,
    picking: step === "time",
    refused: undefined,
    reader,
  });

  // ---- prices of the people the customer can pick (single service) ----
  const [tiered, setTiered] = useState<Set<string> | null | undefined>(undefined);
  useEffect(() => {
    fetchEngineTieredServiceIds(orgSlug).then(setTiered);
  }, [orgSlug]);
  const baseNpr = engine.services.find((s) => s.id === current.serviceId)?.priceNpr ?? provider.services.find((s) => s.id === current.serviceId)?.price ?? current.price ?? 0;
  const priced: PricedService = { id: current.serviceId, priceNpr: baseNpr, isCombo: false, tiered: tiered ? tiered.has(current.serviceId) : null };
  const [personPrices, setPersonPrices] = useState<Record<string, number | null>>({});
  const people = lists[current.serviceId];
  useEffect(() => {
    if (!canChoosePerson || !needsPersonPrice(priced)) return;
    for (const t of people ?? []) fetchEnginePersonPrice(priced, t.id).then((v) => setPersonPrices((m) => ({ ...m, [`${current.serviceId}:${t.id}`]: v })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canChoosePerson, people, tiered]);
  const priceOf = (personId: string | null) => {
    if (personId === null) return priced.priceNpr;
    if (tiered === undefined) return undefined;
    return needsPersonPrice(priced) ? personPrices[`${current.serviceId}:${personId}`] : rowPrice(priced, personId);
  };

  // ---- the day, the time, the tip ----
  const minISO = times.minISO;
  const currentISO = current.date;
  const activeISO = choice.date && choice.date >= minISO ? choice.date : currentISO >= minISO ? currentISO : minISO;
  const chosen = chosenSlot(times.days, activeISO, choice.time);
  const [lost, setLost] = useState<{ date: string; time: string } | null>(null);
  const dropped = Boolean(times.days && !times.checking && choice.time && !chosen);
  if (dropped && (lost?.time !== choice.time || lost?.date !== activeISO)) {
    setLost({ date: activeISO, time: choice.time! });
    setChoice((c) => ({ ...c, date: activeISO, time: undefined }));
  }

  // A tip that switches someone to "Any" is a change of professional: only mode full may offer it.
  const tips = useMemo(() => {
    if (info.mode === "full") return times.tips;
    return new Map([...times.tips].map(([d, t]) => [d, t && t.switched.length === 0 ? t : null]));
  }, [times.tips, info.mode]);
  const tipRows = timesRows.map((r, i) => ({
    serviceId: r.serviceId,
    name: rows[i].name,
    minutes: r.minutes,
    personId: r.personId,
    person: (r.personId && lists[r.serviceId]?.find((t) => t.id === r.personId)) || null,
  }));
  const tip = tips.get(activeISO) ?? null;

  const listsFailed = Object.values(lists).some((l) => l === null);
  const retry = () => {
    setLists({});
    setListTick((n) => n + 1);
    times.refresh();
  };
  const totalMinutes = rows.reduce((sum, r) => sum + r.minutes, 0);
  const total = bookedTotal(rows);
  const when = chosen ? `${dateLabel(activeISO)} · ${chosen.time12}` : null;
  const who = canChoosePerson ? (choice.personId ? (people?.find((t) => t.id === choice.personId)?.name ?? "…") : "Any professional") : null;

  return (
    <section aria-labelledby="reschedule-title" className="flex flex-col gap-8">
      <h1 id="reschedule-title" className="sr-only">
        Reschedule your booking
      </h1>
      <RescheduleHeader step={step} bookingNumber={bookingNumber} studioName={provider.name} onBack={null} />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 pb-24 xl:pb-0">
          <RescheduleTime
            studioName={provider.name}
            mode={info.mode}
            rows={rows as BookedRow[]}
            people={people ?? null}
            canChoosePerson={canChoosePerson}
            currentPersonId={current.personId}
            personId={choice.personId}
            priceOf={priceOf}
            days={times.days}
            tips={tips}
            tipRows={tipRows}
            checking={times.checking}
            failed={times.failed || listsFailed}
            minISO={minISO}
            currentISO={currentISO}
            date={choice.date}
            time={choice.time}
            totalMinutes={totalMinutes}
            studioPhone={info.phone}
            gone={false}
            lost={lost}
            onPerson={(personId) => {
              setLost(null);
              setChoice((c) => ({ ...c, personId }));
            }}
            onDay={(date) => {
              setLost(null);
              setChoice((c) => ({ ...c, date, time: undefined }));
            }}
            onTime={(time) => {
              setLost(null);
              setChoice((c) => ({ ...c, date: activeISO, time }));
            }}
            onAcceptTip={() => {
              if (!tip) return;
              setLost(null);
              setChoice({ date: activeISO, time: tip.time24, personId: single && info.mode === "full" ? (tip.therapistIds[0] ?? null) : choice.personId });
            }}
            onRetry={retry}
          />
        </div>
        <ReschedulePanel
          studioName={provider.name}
          branchLine={selectedBranch?.name ?? null}
          when={when}
          lines={rows.map((r) => ({ name: r.name, detail: [formatMinutes(r.minutes), who ?? r.personName].filter(Boolean).join(" · "), price: r.price }))}
          summary={[when ?? "Pick a day and time", who].filter(Boolean).join(" · ")}
          price={total}
          was={null}
          actionLabel="Continue"
          onAction={() => {}}
          disabled={!chosen || times.checking}
        />
      </div>
      <span hidden>{primaryButtonClass}</span>
    </section>
  );
}

const formatMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);
void minutesToTime12;
void timeToMinutes;
