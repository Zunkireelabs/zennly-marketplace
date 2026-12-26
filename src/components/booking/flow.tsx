"use client";

import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { auth } from "@/lib/auth";
import { useAuth } from "@/lib/auth/auth-provider";
import type { Provider, Service } from "@/lib/providers";
import { useEngineBooking } from "@/lib/booking/use-engine-booking";
import type { EngineTherapist } from "@/lib/booking/engine-data";
import { seedFor, type EngineSeed } from "@/lib/booking/engine-shapes";
import { isStaffProblemCode, isTimeGoneCode, isVisitSlotCode, nearestFreeTimes, type NearTime } from "@/lib/booking/nearest-times";
import { computeSoloSlots, getNepalToday, minutesToTime24, timeToMinutes, type SoloDay } from "@/lib/booking/engine-availability";
import { soloInput, soloStaffFilter } from "@/lib/booking/free-times";
import { createBookingAttempt } from "@/lib/booking/booking-attempt";
import { leaveConfirm, matchingTry, sendTry, tryChoices } from "@/lib/booking/booking-try";
import { readBookedSummary, type BookedSummary } from "@/lib/booking/booked-summary";
import { clearResume, saveResume } from "@/lib/booking/booking-resume";
import { bookingErrorMessage, noAnswerRetryMessage } from "@/lib/booking/engine-errors";
import {
  bookUrl,
  datesBetween,
  lastBookableDay,
  parseBookParams,
  resolveStaffChoice,
  namedStaffId,
  ANY_STAFF,
  type StaffChoice,
  type BookParams,
  type BookStep,
} from "@/lib/booking/booking-route";
import { hasProfessionalStep, limitPicks } from "@/lib/booking/booking-picks";
import { useVisit, type Visit } from "./visit";
import { refusalDays } from "./visit-times";

/**
 * State shared by the booking pages of one connected studio. It lives in the booking layout, so
 * it survives moving between steps; the customer's CHOICES live in the URL (see booking-route.ts).
 * All the real work is done by the ZNLY-333 modules (engine data, availability, booking attempt,
 * booked summary, resume, plain-language errors); this only wires them to the pages.
 */

/** The professional part of the booking, worked out once so every step reads the same answer. */
type StaffState = {
  /** The studio lets customers choose (its bookX setting). Off: nothing about staff shows anywhere. */
  on: boolean;
  /** The list for the chosen service and branch has loaded. */
  ready: boolean;
  /** The list could not be read: the steps say so and offer a retry, rather than quietly booking "any". */
  failed: boolean;
  retry: () => void;
  /** The studio's settings have loaded, so the number of steps is known. Until then the step bar is hidden (no 3 to 4 flicker). */
  known: boolean;
  /** What the step bar counts: stepShown, but it only changes once the chosen service's list is known, so "of 4" never flickers. */
  headerShown: boolean;
  /** The Professional step is part of this booking: on, and 2 or more can do the service (until known: yes). */
  stepShown: boolean;
  list: EngineTherapist[];
  ratings: boolean;
  choice: StaffChoice;
  member: EngineTherapist | null;
  /** "Any professional" or the person's name; null when the studio doesn't offer a choice. */
  withLabel: string | null;
  /** The step the customer must go back to for a missing or no-longer-eligible choice, once known. */
  redirect: BookStep | null;
};

type Confirmation = { name: string; phone: string; country: string; notes: string };

type Flow = {
  provider: Provider;
  engine: ReturnType<typeof useEngineBooking>;
  params: BookParams;
  /** True once the branch in the URL is the engine's selected branch, so branch data is the right branch's. */
  branchReady: boolean;
  multiBranch: boolean;
  /** The one chosen service; null when none, or several (see `visit`). */
  service: Service | null;
  totalMinutes: number;
  /** ZMKT-83: several services in one booking. */
  visit: Visit;
  staff: StaffState;
  /** After a refused booking whose time went: the nearest free times, once the fresh availability is in. */
  recovery: { loading: boolean; times: NearTime[] } | null;
  chooseNearTime: (t: NearTime) => void;
  /** "shallow": edit this step's URL at once, without a navigation (choices made in a sheet). */
  go: (step: BookStep, params?: BookParams, mode?: "push" | "replace" | "shallow") => void;
  /** Real availability for the whole window; null until everything it needs has loaded. */
  days: SoloDay[] | null;
  minISO: string;
  maxISO: string;
  studioPhone: string | null;
  /** ZMKT-178: hours before the start for online rescheduling; null when the studio or RESCHEDULE_ENABLED has it off. */
  rescheduleCutoffHours: number | null;
  submitting: boolean;
  confirmError: string | null;
  outcomeUnknown: boolean;
  locked: boolean;
  /** ZMKT-164: who the locked try was for (true = a guest); null when nothing is locked. */
  lockedForOther: boolean | null;
  booked: BookedSummary | null;
  submit: (c: Confirmation, forName: string | null) => Promise<void>;
  rememberForLogin: () => void;
};

const Ctx = createContext<Flow | null>(null);


export function useBookFlow(): Flow {
  const v = useContext(Ctx);
  if (!v) throw new Error("useBookFlow must be used inside <BookFlow>");
  return v;
}

const BOOKED_KEY = "zennly-booked";

function storedBookedRaw(): string | null {
  try {
    return window.sessionStorage.getItem(BOOKED_KEY);
  } catch {
    return null;
  }
}

const noSubscription = () => () => {};

/** The reply kept for this tab, for a done page that was refreshed. Empty on the server. */
export function useStoredBooked(slug: string): BookedSummary | null {
  const raw = useSyncExternalStore(noSubscription, storedBookedRaw, () => null);
  return useMemo(() => {
    if (!raw) return null;
    try {
      const p = JSON.parse(raw) as { slug?: string; summary?: BookedSummary };
      return p.slug === slug && p.summary ? p.summary : null;
    } catch {
      return null;
    }
  }, [raw, slug]);
}

function storeBooked(slug: string, summary: BookedSummary) {
  try {
    window.sessionStorage.setItem(BOOKED_KEY, JSON.stringify({ slug, summary }));
  } catch {
    // blocked storage: the done page just shows less after a refresh
  }
}

/** `seed` (ZMKT-55): what the server already read for this live studio, so the steps start loaded. */
export function BookFlow({ provider, seed = null, rescheduleEnabled = false, children }: { provider: Provider; seed?: EngineSeed | null; rescheduleEnabled?: boolean; children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <Keyed provider={provider} seed={seed} rescheduleEnabled={rescheduleEnabled}>
        {children}
      </Keyed>
    </Suspense>
  );
}

// A different branch means different services, hours and availability, so everything branch-scoped
// starts clean: the engine hook's data is simply thrown away with the key.
// With a seed the fresh start costs no bookX call: org, branches and services come from it again.
function Keyed({ provider, seed, rescheduleEnabled, children }: { provider: Provider; seed: EngineSeed | null; rescheduleEnabled: boolean; children: React.ReactNode }) {
  const sp = useSearchParams();
  return (
    <Inner key={sp.get("branch") ?? ""} provider={provider} seed={seed} rescheduleEnabled={rescheduleEnabled}>
      {children}
    </Inner>
  );
}

function Inner({ provider, seed, rescheduleEnabled, children }: { provider: Provider; seed: EngineSeed | null; rescheduleEnabled: boolean; children: React.ReactNode }) {
  const router = useRouter();
  const sp = useSearchParams();
  // ZMKT-83: the studio's max and which services are combos. Both arrive with the engine's reads, which
  // need the params, so they are kept in state and set during the render that first sees them.
  const [rules, setRules] = useState<{ max: number | null; combos: string }>({ max: null, combos: "" });
  const params = useMemo(() => {
    const combos = new Set(rules.combos.split(","));
    return limitPicks(parseBookParams(sp, (id) => combos.has(id)), rules.max);
  }, [sp, rules]);
  const { user, ready, openLogin } = useAuth();
  // A seed that doesn't know the URL's branch is out of date (the branch list changed since it was
  // read): this mount reads the branches from the browser instead, so the branch is found and the
  // Services step doesn't send the customer back to Location, round and round (ZMKT-55).
  const usableSeed = useMemo(() => seedFor(seed, params.branch), [seed, params.branch]);
  const service = useMemo(() => provider.services.find((s) => s.id === params.service) ?? null, [provider.services, params.service]);
  const totalMinutes = service ? Math.max(...service.durations) : 0;
  // ZMKT-52: availability is read for the chosen service and its duration (bookX's own rule).
  const availabilityFor = useMemo(() => (service ? { serviceId: service.id, durationMinutes: totalMinutes } : null), [service, totalMinutes]);
  const engine = useEngineBooking(provider, true, true, usableSeed, params.branch ?? null, availabilityFor);

  // Put the branch named in the URL in place (a one-branch studio is picked by the hook itself).
  const { branches, branchesLoaded, selectedBranch, pickBranch } = engine;
  useEffect(() => {
    if (!branchesLoaded || !params.branch || selectedBranch?.id === params.branch) return;
    const b = branches.find((x) => x.id === params.branch);
    if (b) pickBranch(b);
  }, [branchesLoaded, branches, params.branch, selectedBranch, pickBranch]);
  const branchReady = Boolean(params.branch && selectedBranch?.id === params.branch);

  const max = engine.maxServices ?? null;
  // A refused time's nearest-times offer belongs to Confirm only: leaving Confirm drops it.
  const [recoveryFor, setRecoveryFor] = useState<{ date: string; time: string; version: number; visit?: boolean } | null>(null);
  const visit = useVisit({ provider, engine, params, branchReady, max, refused: recoveryFor?.date });
  // Booked on their own: combos, and couple services (ZMKT-87).
  const combos = [...engine.services.filter((s) => s.isCombo).map((s) => s.id), ...visit.couples].join(",");
  if (rules.max !== max || rules.combos !== combos) setRules({ max, combos });

  // Who can do this service here: asked as soon as a service is in the URL, so the Professional step is
  // instant. Only for a studio that lets customers choose.
  const { loadGenderCounts, genderCountsKey, loadTherapists, therapistsKey, therapists, showStaffSelection } = engine;
  const staffOn = showStaffSelection;
  useEffect(() => {
    if (branchReady && service && staffOn) loadTherapists(service.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchReady, service?.id, staffOn]);

  const staffReady = Boolean(staffOn && selectedBranch && service && therapistsKey === `${selectedBranch.id}:${service.id}`);
  const staffList = useMemo(() => (staffReady ? therapists : []), [staffReady, therapists]);
  const eligibleIds = useMemo(() => staffList.map((t) => t.id), [staffList]);
  const staffChoice = useMemo(() => resolveStaffChoice(params.staff, eligibleIds), [params.staff, eligibleIds]);
  const count = visit.picks.ids.length;
  const firstList = visit.lists[visit.picks.ids[0]];
  const stepShown = visit.on
    ? count === 0
      ? staffOn
      : hasProfessionalStep(staffOn, count, firstList?.map((t) => t.id))
    : staffOn && (!staffReady || staffList.length >= 2);
  const staffMember = staffChoice.kind === "kept" ? (staffList.find((t) => t.id === staffChoice.staffId) ?? null) : null;
  const namedId = namedStaffId(staffOn, staffChoice);

  // The headcount of eligible staff is per service (as in the drawer). Only the no-staff-choice path needs
  // it: with a choice on, availability comes from the professionals themselves (unless nobody is eligible).
  useEffect(() => {
    if (!branchReady || !service) return;
    if (!staffOn || (staffReady && staffList.length === 0)) loadGenderCounts(service.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchReady, service?.id, staffOn, staffReady, staffList.length]);

  const staffFilter = useMemo(
    () => (!staffOn || !staffReady ? null : soloStaffFilter(staffChoice, eligibleIds)),
    [staffOn, staffReady, staffChoice, eligibleIds]
  );

  // Keep the step bar's count steady: follow stepShown only while it is settled for the chosen service.
  const staffSettled = branchReady && (!staffOn || (visit.on ? count > 1 || Boolean(firstList) : staffReady));
  const [headerShown, setHeaderShown] = useState<boolean | null>(null);
  if (staffSettled && headerShown !== stepShown) setHeaderShown(stepShown);

  const staff: StaffState = {
    failed: Boolean(staffOn && !staffReady && selectedBranch && service && engine.therapistsFailedKey === `${selectedBranch.id}:${service.id}`),
    retry: () => {
      if (service) loadTherapists(service.id);
    },
    known: engine.orgLoaded,
    headerShown: headerShown ?? stepShown,
    on: staffOn,
    ready: staffReady,
    stepShown,
    list: staffList,
    ratings: engine.enableStaffRatings,
    choice: staffChoice,
    member: staffMember,
    // Nothing is said about "With:" until there is a choice (or nothing to choose from), or a chosen person's name is known.
    withLabel: !staffOn ? null : staffMember ? staffMember.name : namedId || (staffChoice.kind === "none" && stepShown) ? null : "Any professional",
    redirect:
      !staffOn || !staffReady
        ? null
        : staffChoice.kind === "not-eligible" || (stepShown && staffChoice.kind === "none")
          ? "professional"
          : null,
  };

  const go = useCallback<Flow["go"]>(
    (step, p, mode = "push") => {
      if (step !== "confirm") setRecoveryFor(null);
      const url = bookUrl(provider.slug, step, p ?? {});
      if (mode === "shallow") window.history.replaceState(null, "", url);
      else if (mode === "replace") router.replace(url, { scroll: false }); // a replace edits the URL in place: never jump the page
      else router.push(url);
    },
    [provider.slug, router]
  );

  // The bookable window is today (Kathmandu) to today + the branch's advance-booking days.
  const minISO = useMemo(() => getNepalToday(), []);
  const maxISO = lastBookableDay(minISO, engine.advanceBookingDays);

  const days = useMemo(() => {
    if (!branchReady || !selectedBranch || !service || !engine.availabilityLoaded) return null;
    if (staffOn && (!staffReady || staffFilter === undefined)) return null;
    // No staff filter (no choice, or nobody eligible): the headcount decides, so it must have loaded.
    if (!staffFilter && genderCountsKey !== `${selectedBranch.id}:${service.id}`) return null;
    return computeSoloSlots({
      dates: datesBetween(minISO, maxISO),
      ...soloInput(engine, {
        staffFilter: staffFilter ?? null,
        totalMinutes,
        enableRooms: engine.enableRooms,
        genderCounts: engine.genderCounts,
        onlineCapacity: selectedBranch.onlineBookingCapacity,
      }),
    });
  }, [branchReady, selectedBranch, service, engine, genderCountsKey, minISO, maxISO, totalMinutes, staffOn, staffReady, staffFilter]);

  // ---- booking ----
  const attemptRef = useRef(createBookingAttempt());
  const [submitting, setSubmitting] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [outcomeUnknown, setOutcomeUnknown] = useState(false);
  const [locked, setLocked] = useState(false);
  const [forOther, setForOther] = useState(false);
  const [booked, setBooked] = useState<BookedSummary | null>(null);
  // ZMKT-84: once the done screen is left, the next booking is a new one and gets Confirm's checks again.
  const pathname = usePathname();
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    if (!pathname.endsWith("/done")) setBooked(null);
  }
  // ZMKT-82: this flow stays mounted after a booking (Back from the done screen), so the next one needs its own id.
  useEffect(() => {
    if (!pathname.endsWith("/confirm")) leaveConfirm(attemptRef.current);
  }, [pathname]);
  const studioPhone = selectedBranch?.phone ?? null;

  // ZMKT-164: another account never inherits this one's try, and a lock never follows the customer to other
  // choices (its note stays). A saved try for the choices on screen is picked up again.
  /* eslint-disable react-hooks/set-state-in-effect -- follows the URL, the account and localStorage */
  useEffect(() => {
    const attempt = attemptRef.current;
    const otherAccount = Boolean(ready && user && attempt.signedIn(user.id));
    const choices = !submitting && !booked && pathname.endsWith("/confirm") ? tryChoices(provider.slug, params) : null;
    const otherChoices = choices !== null && attempt.choose(JSON.stringify(choices));
    if (otherAccount || otherChoices) {
      setLocked(false);
      setOutcomeUnknown(false);
      setConfirmError(null);
      setRecoveryFor(null);
    }
    if (!ready || !user || !choices || attempt.locked()) return;
    const saved = matchingTry(choices, user.id);
    if (!saved) return;
    attempt.resume(saved.requestId);
    setForOther(saved.forOther);
    setLocked(true);
    setConfirmError(null);
  }, [ready, user, submitting, booked, pathname, provider.slug, params]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // A refused booking whose time went (taken, room or online limit full): the nearest free times for the
  // same choices, once fresh availability has landed. Never raw error text.
  const availabilityVersion = engine.availabilityVersion;
  const { refreshAvailability } = engine;
  const { multi } = visit;
  const { days: visitDays, failed: visitFailed, refresh: refreshVisit, refusedOpen } = visit.times;
  const recovery = useMemo(() => {
    if (!recoveryFor) return null;
    const want = { date: recoveryFor.date, time24: recoveryFor.time };
    // ZMKT-87 (B14b): with an Any row, only starts bookX lists.
    const near = (from: SoloDay[]) => nearestFreeTimes(refusalDays(from, want.date, refusedOpen), want);
    const asking = refusedOpen === undefined;
    // A visit's days are dropped while they are read again, so any days here are fresh ones.
    if (recoveryFor.visit) return { loading: (!visitDays && !visitFailed) || asking, times: visitDays ? near(visitDays) : [] };
    const fresh = engine.availabilityVersion > recoveryFor.version && days;
    return { loading: !fresh || asking, times: fresh ? near(days) : [] };
  }, [recoveryFor, engine.availabilityVersion, days, visitDays, visitFailed, refusedOpen]);

  const chooseNearTime = useCallback(
    (t: NearTime) => {
      setRecoveryFor(null);
      setConfirmError(null);
      go("confirm", { ...params, date: t.date, time: t.time24.slice(0, 5), notice: undefined }, "replace");
    },
    [go, params]
  );

  const rememberForLogin = useCallback(() => {
    if (!service || !params.date || !params.time) return;
    saveResume({
      slug: provider.slug,
      branchId: params.branch ?? null,
      serviceId: service.id,
      staffId: staffOn && params.staff && params.staff !== ANY_STAFF ? params.staff : null,
      date: params.date,
      minutes: timeToMinutes(params.time),
    });
  }, [provider.slug, params, service, staffOn]);

  const submit = useCallback<Flow["submit"]>(
    async (c, forName) => {
      if (!user) {
        rememberForLogin();
        openLogin("booking");
        return;
      }
      const choices = tryChoices(provider.slug, params);
      if (!selectedBranch || (!service && !multi) || !choices || !params.date || !params.time) return;
      setConfirmError(null);
      setSubmitting(true);
      attemptRef.current.choose(JSON.stringify(choices));
      setForOther(forName !== null);
      const send = async (): Promise<{ ok?: boolean; booking?: unknown; errorCode?: string; rowIndex?: number } | null> => {
        try {
          const res = await fetch("/api/booking/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              providerSlug: provider.slug,
              branchId: selectedBranch.id,
              // ZMKT-87: several services go as rows, in pick order. One service is today's request.
              ...(multi ? { rows: visit.rows.map((r) => ({ serviceId: r.serviceId, therapistId: r.personId })) } : { serviceId: service!.id }),
              date: params.date,
              startTime: `${params.time}:00`,
              customerName: forName ?? c.name.trim(),
              customerPhone: c.phone.trim(),
              customerCountry: c.country,
              forSomeoneElse: forName !== null,
              specialRequests: c.notes || null,
              // A named professional only; "any" (or no choice) sends nothing and the studio assigns.
              therapistIds: !multi && namedId ? [namedId] : null,
              // Same id on every retry of this attempt: the studio's system replays it rather than booking twice.
              clientRequestId: attemptRef.current.key(),
            }),
          });
          return await res.json().catch(() => null);
        } catch {
          return null;
        }
      };
      const { reply, settled } = await sendTry(attemptRef.current, { ...choices, forOther: forName !== null }, user.id, send);
      setLocked(attemptRef.current.locked());
      setSubmitting(false);
      if (settled.kind === "booked") {
        clearResume();
        // The studio accepted the phone and the server saved it: reload the cached account so the next
        // booking in this visit is pre-filled with it (ZMKT-74). Fire and forget; never affects the booking.
        void auth.refresh().catch(() => {});
        const read = readBookedSummary(settled.booking);
        // bookX's visit reply carries ids only: the names come from the lists the customer chose from.
        const people = Object.values(visit.lists).flatMap((l) => l ?? []);
        const summary = {
          ...(read.lines
            ? { ...read, lines: read.lines.map((l) => ({ ...l, who: people.find((t) => t.id === l.therapistId)?.name ?? null })) }
            : { ...read, withLabel: staff.withLabel }),
          priceMayChange: visit.priceNote,
        };
        // The times just taken must not be offered to this customer's next booking (ZMKT-84).
        refreshAvailability();
        refreshVisit();
        setRecoveryFor(null);
        setBooked(summary);
        storeBooked(provider.slug, summary);
        router.replace(bookUrl(provider.slug, "done", { branch: selectedBranch.id }));
      } else if (settled.kind === "refused" && multi && isVisitSlotCode(settled.errorCode)) {
        // B6: nothing was booked; offer other starts that fit every service.
        setRecoveryFor({ date: params.date, time: params.time, version: 0, visit: true });
        if (isStaffProblemCode(settled.errorCode)) visit.reload();
        refreshVisit();
      } else if (settled.kind === "refused" && !multi && isStaffProblemCode(settled.errorCode)) {
        // The professional can't take it: back to choosing one, with a plain message there. Ask for the list
        // again first, so someone just switched off (or no longer eligible) drops out of it.
        loadTherapists(service!.id);
        go("professional", { branch: selectedBranch.id, service: service!.id, notice: "staff" }, "replace");
      } else if (settled.kind === "refused") {
        const row = multi && typeof reply?.rowIndex === "number" ? visit.rows[reply.rowIndex] : undefined;
        setConfirmError(`${row ? `${row.name}: ` : ""}${bookingErrorMessage(settled.errorCode)}`);
        if (!multi && isTimeGoneCode(settled.errorCode)) {
          setRecoveryFor({ date: params.date, time: params.time, version: availabilityVersion });
          refreshAvailability();
          refreshVisit(); // so bookX's open times are asked again too
        } else setRecoveryFor(null);
      } else if (settled.kind === "login") {
        // The session ran out. Nothing is re-sent by itself: they log in and press Confirm.
        rememberForLogin();
        openLogin("booking");
      } else if (settled.kind === "gave-up") {
        setOutcomeUnknown(true);
      }
    },
    [user, rememberForLogin, openLogin, selectedBranch, service, params, provider.slug, router, namedId, staff.withLabel, go, refreshAvailability, availabilityVersion, loadTherapists, multi, visit, refreshVisit]
  );

  const value: Flow = {
    provider,
    engine,
    params,
    branchReady,
    multiBranch: engine.branches.length > 1,
    service,
    totalMinutes,
    visit,
    staff,
    recovery,
    chooseNearTime,
    go,
    days,
    minISO,
    maxISO,
    studioPhone,
    rescheduleCutoffHours: rescheduleEnabled ? (engine.rescheduleCutoffHours ?? null) : null,
    submitting,
    // Locked with nothing in flight = one send had no answer (or a saved try was picked up).
    confirmError: locked && !submitting ? noAnswerRetryMessage(studioPhone) : confirmError,
    outcomeUnknown,
    locked,
    lockedForOther: locked ? forOther : null,
    booked,
    submit,
    rememberForLogin,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** 24-hour "HH:MM" for a slot, the form the URL and the booking request use. */
export function slotTime(s: { time24: string }): string {
  return minutesToTime24(timeToMinutes(s.time24));
}
