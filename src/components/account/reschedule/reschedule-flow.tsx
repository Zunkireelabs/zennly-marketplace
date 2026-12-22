"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useStudioHistory } from "@/components/account/account-data-provider";
import { CallLink } from "@/components/account/cancel-sheet";
import { useVisitTimes } from "@/components/booking/visit-times";
import { useAuth } from "@/lib/auth/auth-provider";
import { getNepalToday } from "@/lib/booking/engine-availability";
import {
  bookedRows,
  bookedTotal,
  moves,
  type KeptMove,
  pickPerson,
  togglePersons,
  type Choice,
  findVisit,
  insideCutoff,
  newPrices,
  startDay,
  CONTACT_STUDIO,
  backToTimes,
  refusalLine,
  rescheduleInfoOf,
  startsOf,
  isNoChange,
  newPeopleOf,
  type BookedRow,
  type RescheduleInfo,
} from "@/lib/account/reschedule";
import type { Moved } from "@/lib/booking/reschedule-contract";
import type { Visit } from "@/lib/account/appointments";
import type { Provider } from "@/lib/providers";
import { dateLabel } from "@/components/provider/booking-drawer";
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
import { OutcomeNotice, RescheduleDone, type Unmoved } from "./reschedule-outcome";
import { outlineButtonClass, RescheduleHeader, ReschedulePanel } from "./reschedule-parts";
import { RescheduleReview } from "./reschedule-review";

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
  const { user } = useAuth();
  const userId = user?.id ?? "";
  // ZMKT-129: a move that landed after the customer left this page. The old number is gone from the list by now, so this comes first.
  const left = useSyncExternalStore(moves.subscribe, () => moves.get(userId), () => moves.get(userId));
  const [held, setHeld] = useState<{ userId: string; entry: KeptMove } | null>(null);
  const due = left.find((k) => !k.seen && k.slug === slug && k.bookingNumber === bookingNumber);
  // Held once found: showing it marks it seen, and it must stay on screen for as long as they are here.
  const heldHere = held && held.userId === userId && held.entry.slug === slug && held.entry.bookingNumber === bookingNumber ? held.entry : null;
  if (due && !heldHere) setHeld({ userId, entry: due });
  const found = useMemo(() => (results ? findVisit(results[slug], slug, bookingNumber, new Date()) : undefined), [results, slug, bookingNumber]);
  // Once the booking is in hand it is kept: a move makes the number we were asked for disappear from the list.
  const [kept, setKept] = useState<{ visit: Visit; upcoming: boolean } | null>(null);
  if (!kept && found) setKept(found);
  const at = kept ?? found;

  // Before anything that reads the list: the number this link is for is no longer in it.
  if (heldHere) return <KeptDone key={`${slug}:${bookingNumber}`} entry={heldHere} userId={userId} />;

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
  const allowed = at.upcoming && info.allowed && info.branchId !== null && startsOf(at.visit) !== undefined && bookedTotal(bookedRows(at.visit)) !== null;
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

/** The Done screen for a move that landed after the customer left. Showing it is what marks it seen. */
function KeptDone({ entry, userId }: { entry: KeptMove; userId: string }) {
  const { reload } = useStudioHistory();
  const router = useRouter();
  const [synced, setSynced] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const read = () => reload().then((ok) => setSyncFailed(!ok), () => setSyncFailed(true));
  useEffect(() => {
    moves.markSeen(userId, entry.key);
    void read().then(() => setSynced(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <RescheduleDone moved={entry.moved} studioName={entry.studioName} studioImage={entry.studioImage} rows={entry.rows} ready={synced} syncFailed={syncFailed} onRetry={() => void read()} onDone={() => router.push("/account/appointments")} />
  );
}

function RescheduleBooking({
  provider,
  seed,
  slug,
  bookingNumber,
  visit,
  info,
  onChanged,
}: {
  provider: Provider;
  seed: EngineSeed | null;
  slug: string;
  bookingNumber: string;
  visit: Visit;
  info: RescheduleInfo;
  onChanged: () => Promise<boolean>;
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
  const [choice, setChoice] = useState<Choice>({ date: undefined, time: undefined, personId: current.personId, personOpen: false });
  const [step, setStep] = useState<"time" | "review">("time");
  const [outcome, setOutcome] = useState<Unmoved | null>(null);
  const [token, setToken] = useState(0);
  const [moved, setMoved] = useState<Moved | null>(null);
  const [sending, setSending] = useState(false);
  // Appointments has caught up with the move, so Done may send the customer back to it.
  const [synced, setSynced] = useState(false);
  const [syncFailed, setSyncFailed] = useState(false);
  const busy = useRef(false);
  // The price the route last said is the right one. Confirm sends it, with a new key (the mover makes one for a new ask).
  const [priceOverride, setPriceOverride] = useState<{ now: number; was: number | null } | null>(null);
  const router = useRouter();
  const { user, openLogin } = useAuth();
  const userId = user?.id ?? "";
  // Whether this page is still showing, when the answer lands: a move that lands after leaving is kept for Appointments to tell them.
  const onScreen = useRef(true);
  useEffect(() => {
    onScreen.current = true;
    return () => {
      onScreen.current = false;
    };
  }, []);
  const fresh = () => {
    setOutcome(null);
    setPriceOverride(null);
  };

  // One starting day, for what the screen shows and for the times asked about (never "today" for one and the booking's day for the other).
  const today = useMemo(() => getNepalToday(), []);
  const activeISO = startDay(choice.date, current.date, today);

  const timesRows = rows.map((r) => ({ serviceId: r.serviceId, minutes: r.minutes, personId: single && info.mode === "full" ? choice.personId : r.personId }));
  const times = useVisitTimes({
    engine,
    orgSlug,
    on: true,
    branchReady,
    rows: timesRows,
    lists,
    date: activeISO,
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
  const oldTotal = bookedTotal(rows)!;
  const personChanged = single && info.mode === "full" && choice.personId !== current.personId;
  // ZMKT-137: the day, the time and the professional the booking already has is not a move (the route refuses it too).
  const noChange = isNoChange(current, activeISO, chosen?.time24, personChanged);
  const picked = personChanged ? priceOf(choice.personId) : oldTotal;
  // newTotal is what we show (null: the price couldn't be read). askedTotal is what Confirm sends to be compared: an unread
  // price falls back to the old total, and PRICE_CHANGED is the safety net.
  const { shown: newTotal, asked: askedTotal } = newPrices(priceOverride?.now, picked, oldTotal);
  const priceReady = !personChanged || picked !== undefined;
  const personName = (id: string | null) => (id ? (people?.find((t) => t.id === id)?.name ?? "…") : null);
  const who = canChoosePerson ? (personName(choice.personId) ?? "Any professional") : null;
  const when = chosen ? `${dateLabel(activeISO)} · ${chosen.time12}` : null;
  // A refusal after which this screen can't be used any more: only the notice and its way out are shown.
  const blocked = outcome?.kind === "refused" && (CONTACT_STUDIO.has(outcome.refusal.code) || outcome.refusal.code === "BOOKING_CHANGED");

  const confirm = async () => {
    if (busy.current || !chosen || !priceReady) return;
    busy.current = true;
    setSending(true);
    const { out, synced: reread } = await moves.move(
      userId,
      {
        studio: slug,
        bookingNumber,
        newDate: activeISO,
        newStart: chosen.time24.slice(0, 5),
        professionalId: single && info.mode === "full" ? choice.personId : null,
        expectedPrice: askedTotal,
        expectedStarts: startsOf(visit)!,
      },
      { rows, studioName: provider.name, studioImage: provider.image || null, onScreen: () => onScreen.current },
      onChanged
    );
    busy.current = false;
    setSending(false);
    setToken((t) => t + 1);
    if (out.kind === "moved") {
      setOutcome(null);
      setMoved(out.moved);
      void reread!.then((ok) => {
        setSyncFailed(!ok);
        setSynced(true);
      });
      return;
    }
    setOutcome(out);
    if (out.kind !== "refused") return;
    const r = out.refusal;
    if (r.code === "PRICE_CHANGED" && typeof r.newPrice === "number") setPriceOverride({ now: r.newPrice, was: typeof r.oldPrice === "number" ? r.oldPrice : null });
    if (backToTimes(r.code)) {
      // The time we offered went (or the day is too far ahead): read the times again and send them back to choose.
      setChoice((c) => ({ ...c, time: undefined }));
      times.refresh();
      setStep("time");
    }
    if (r.code === "BOOKING_CHANGED") void onChanged();
  };

  // Not while a move is out: a different selection must never take the answer of one still being sent.
  const back = () => {
    if (busy.current) return;
    fresh();
    setStep("time");
  };

  // A new screen: focus its heading, so a screen reader says where it is and the page starts at the top.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo?.({ top: 0 });
    if (step === "review") document.getElementById("reschedule-review-title")?.focus();
  }, [step]);

  if (moved) {
    return (
      <RescheduleDone moved={moved} studioName={provider.name} studioImage={provider.image || null} rows={rows} ready={synced} syncFailed={syncFailed} onRetry={() => void onChanged().then((ok) => setSyncFailed(!ok))} onDone={() => router.push("/account/appointments")} />
    );
  }

  const cutoff = chosen && insideCutoff(activeISO, chosen.time24, info.cutoffHours, new Date()) ? { hours: info.cutoffHours! } : null;
  const lines = rows.map((r) => ({ name: r.name, detail: [formatMinutes(r.minutes), who ?? r.personName].filter(Boolean).join(" · "), price: single ? newTotal : r.price }));
  const review = step === "review" && chosen;

  if (blocked && outcome) {
    return (
      <section aria-labelledby="reschedule-title" className="flex flex-col gap-6">
        <h1 id="reschedule-title" className="sr-only">
          Reschedule your booking
        </h1>
        <RescheduleHeader step="review" bookingNumber={bookingNumber} studioName={provider.name} onBack={null} />
        <OutcomeNotice outcome={outcome} token={token} studioName={provider.name} phone={info.phone} cutoffHours={info.cutoffHours} onLogIn={() => openLogin("login")} onBackToTimes={() => {}} />
      </section>
    );
  }

  return (
    <section aria-labelledby="reschedule-title" className="flex flex-col gap-8">
      <h1 id="reschedule-title" className="sr-only">
        Reschedule your booking
      </h1>
      <RescheduleHeader
        step={review ? "review" : "time"}
        bookingNumber={bookingNumber}
        studioName={provider.name}
        onBack={review ? back : null}
        backDisabled={sending}
      />
      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6 pb-24 xl:pb-0">
          {outcome && (
            <OutcomeNotice
              outcome={outcome}
              token={token}
              studioName={provider.name}
              phone={info.phone}
              cutoffHours={info.cutoffHours}
              onLogIn={() => openLogin("login")}
              onBackToTimes={back}
            />
          )}
          {review ? (
            <RescheduleReview
              studioName={provider.name}
              rows={rows}
              newDate={activeISO}
              newTime={chosen.time24.slice(0, 5)}
              newPeople={newPeopleOf(single, info.mode, personChanged, personName(choice.personId))}
              oldTotal={oldTotal}
              newTotal={newTotal}
              priceMayChange={single && info.mode === "full" && choice.personId === null && priced.tiered === true}
              priceRefused={priceOverride ? { oldPrice: priceOverride.was } : null}
              insideCutoff={cutoff}
              lastMove={info.movesLeft === 1}
              cutoffHours={info.cutoffHours}
            />
          ) : (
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
              noChange={noChange}
              totalMinutes={totalMinutes}
              studioPhone={info.phone}
              lost={lost}
              personOpen={choice.personOpen}
              onTogglePerson={() => setChoice(togglePersons)}
              onPerson={(personId) => {
                fresh();
                setLost(null);
                setChoice((c) => pickPerson(c, personId));
              }}
              onDay={(date) => {
                fresh();
                setLost(null);
                setChoice((c) => ({ ...c, date, time: undefined }));
              }}
              onTime={(time) => {
                fresh();
                setLost(null);
                setChoice((c) => ({ ...c, date: activeISO, time }));
              }}
              onAcceptTip={() => {
                if (!tip) return;
                fresh();
                setLost(null);
                setChoice({ date: activeISO, time: tip.time24, personId: single && info.mode === "full" ? (tip.therapistIds[0] ?? null) : choice.personId, personOpen: false });
              }}
              onRetry={retry}
            />
          )}
        </div>
        <ReschedulePanel
          studioName={provider.name}
          branchLine={selectedBranch?.name ?? null}
          when={when}
          lines={lines}
          summary={review ? `${rows.length > 1 ? `${rows.length} services` : rows[0].name} · ${formatMinutes(totalMinutes)}` : [when ?? "Pick a day and time", who].filter(Boolean).join(" · ")}
          price={review || personChanged ? newTotal : oldTotal}
          was={review || personChanged ? oldTotal : null}
          actionLabel={review ? (sending ? "Moving…" : "Confirm reschedule") : "Continue"}
          onAction={review ? confirm : () => { fresh(); setStep("review"); }}
          disabled={sending || (!review && (!chosen || noChange || times.checking || !priceReady))}
        />
      </div>
    </section>
  );
}

const formatMinutes = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`);
