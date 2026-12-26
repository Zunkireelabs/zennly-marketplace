"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Provider } from "@/lib/providers";
import { branchBookability, getNepalToday, type Bookability, type BranchHours } from "./engine-availability";
import { initialBranch, needsLocationStep as shouldAskForLocation } from "./engine-branches";
import { isEngineActive } from "./engine-flag";
import { createLatestRequest } from "./latest-request";
import {
  fetchEngineOrg,
  fetchEngineOnlineBooking,
  fetchEngineBranches,
  fetchEngineBranchServices,
  fetchEngineAvailabilityWindow,
  fetchEngineBranchHours,
  fetchEngineRoomCount,
  fetchEngineClosedRanges,
  fetchEngineGenderHeadcount,
  fetchEngineTherapists,
  fetchEngineTherapistWindow,
  type EngineTherapist,
  type EngineTherapistBusyRow,
  type EngineBranch,
  type EngineService,
  type EngineBooking,
  type EngineRoom,
  type ClosedRange,
  type NoStaffStarts,
} from "./engine-data";
import { servicesForBranch, type EngineSeed } from "./engine-shapes";

/**
 * ZMKT-52: what an availability read belongs to. Branch, service and duration only — never the date, so a date
 * click never reads again. null = no service chosen yet (nothing to read).
 */
export function availabilityKeyFor(branchId: string | null, serviceId: string | null, durationMinutes: number | null): string | null {
  return branchId && serviceId ? `${branchId}:${serviceId}:${durationMinutes ?? ""}` : null;
}

/** Times may be computed only from a read made for the current choice (never another service's window). */
export function availabilityMatches(currentKey: string | null, loadedKey: string | null): boolean {
  return currentKey !== null && loadedKey === currentKey;
}

/**
 * All the engine state a connected provider's drawer needs: branch resolution (book-spa's own
 * auto-select-when-one / BranchGate-when-many behaviour, provider-profile-flow/index.jsx:104-120),
 * branch-scoped services, and the raw ingredients computeSoloSlots (engine-availability.ts)
 * turns into real slots. `active` is false — and every fetch below a no-op — for unconnected
 * providers or with the flag off, so this hook changes nothing about today's drawer unless both
 * are true.
 *
 * Each "Loaded" flag is set to true only inside its fetch's success path, never reset to false
 * synchronously at the top of an effect — React's set-state-in-effect rule flags that pattern
 * (an unconditional setState as the first line of an effect body can cascade an extra render),
 * and the realistic case it would guard against here (branch A's data still showing while
 * branch B's fetch is in flight) is a brief, harmless staleness during a within-drawer branch
 * change, not a correctness issue.
 */
export function useEngineBooking(
  provider: Provider,
  open: boolean,
  withStaff = false,
  /**
   * ZMKT-55: org, branches, services and links the server already read (booking pages only). With
   * it, those start loaded and are never fetched from the browser; without it (the drawer, or the
   * server read failed) everything is fetched as before. Availability is always fetched live.
   */
  seedIn: EngineSeed | null = null,
  /** The branch in the URL, so a seeded page has its branch (and services) from the first render. */
  initialBranchId: string | null = null,
  /**
   * ZMKT-52: the chosen service and its duration. Availability is read for it (bookX's own booking page does the
   * same), so a studio with "staff must be available" on never offers a start nobody is free for. No service yet:
   * nothing is read.
   */
  availabilityFor: { serviceId: string; durationMinutes: number } | null = null
) {
  const active = isEngineActive(provider.engineProviderId);
  const orgSlug = provider.engineProviderId;
  const seed = active ? seedIn : null;

  const [enableRooms, setEnableRooms] = useState(() => seed?.org.enableRooms ?? true);
  // The studio's own staff settings (bookX settings), read with the org. Only the booking pages ask for staff.
  const [orgLoaded, setOrgLoaded] = useState(seed !== null);
  const [showStaffSelection, setShowStaffSelection] = useState(() => seed?.org.showStaffSelection ?? false);
  const [enableStaffRatings, setEnableStaffRatings] = useState(() => seed?.org.enableStaffRatings ?? false);
  // (The studio's word for staff is kept but not used in headings, as with a fetched org.)
  const [staffLabel, setStaffLabel] = useState(() => seed?.org.staffLabel ?? "Professional");
  // ZMKT-83: the most services one booking can take (1 = several services is off). null = not read yet.
  const [maxServices, setMaxServices] = useState<number | null>(null);
  // ZMKT-110: from the same read. null = online cancelling is off, or not read (yet).
  const [cancelCutoffHours, setCancelCutoffHours] = useState<number | null>(null);
  const [rescheduleCutoffHours, setRescheduleCutoffHours] = useState<number | null>(null);
  const [branches, setBranches] = useState<EngineBranch[]>(() => seed?.branches ?? []);
  const [branchesLoaded, setBranchesLoaded] = useState(seed !== null);
  const [selectedBranch, setSelectedBranch] = useState<EngineBranch | null>(() =>
    seed ? (seed.branches.find((b) => b.id === initialBranchId) ?? initialBranch(seed.branches)) : null
  );

  const [fetchedServices, setServices] = useState<EngineService[]>([]);
  const [fetchedServicesLoaded, setServicesLoaded] = useState(false);
  // Seeded: the branch's services come from the seed, through the same narrowing as the browser read.
  const seededServices = useMemo(
    () => (seed && selectedBranch ? servicesForBranch(seed, selectedBranch.id) : null),
    [seed, selectedBranch]
  );
  const services = seededServices ?? fetchedServices;
  const servicesLoaded = seededServices !== null || fetchedServicesLoaded;

  const [rooms, setRooms] = useState<EngineRoom[]>([]);
  const [bookings, setBookings] = useState<EngineBooking[]>([]);
  const [noStaffStarts, setNoStaffStarts] = useState<NoStaffStarts>(() => new Set());
  // null = couldn't be loaded; the drawer then offers no slots rather than guessing.
  const [closedRanges, setClosedRanges] = useState<ClosedRange[] | null>(null);
  const [hours, setHours] = useState<BranchHours | null>(null);
  // "branchId:serviceId:duration" the availability above was read for. availabilityLoaded is true only while it
  // matches the current choice: a window read for another service (without its no_staff starts) never shows times.
  const [loadedAvailabilityKey, setLoadedAvailabilityKey] = useState<string | null>(null);
  // A read of bookings, rooms, closed days or hours failed: no times are offered, the page says so (ZMKT-55).
  const [availabilityFailed, setAvailabilityFailed] = useState(false);

  // Who can do the chosen service here, and when each is busy. null window = couldn't be read.
  const [therapists, setTherapists] = useState<EngineTherapist[]>([]);
  // "branchId:serviceId" the list above was loaded for, so a caller can wait for the RIGHT one.
  const [therapistsKey, setTherapistsKey] = useState<string | null>(null);
  // "branchId:serviceId" whose staff list could not be read (so the step can offer a retry, not skip itself).
  const [therapistsFailedKey, setTherapistsFailedKey] = useState<string | null>(null);
  const [therapistWindow, setTherapistWindow] = useState<EngineTherapistBusyRow[] | null>(null);
  // Counts every finished availability load, so a caller can tell a refresh has landed.
  const [availabilityVersion, setAvailabilityVersion] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  const [genderCounts, setGenderCounts] = useState({ male: 0, female: 0 });
  // "branchId:serviceId" the headcount above was loaded for, so a caller can wait for the RIGHT one.
  const [genderCountsKey, setGenderCountsKey] = useState<string | null>(null);
  // "branchId:serviceId" whose headcount could not be read. Cleared only by a later answer, so a retry never
  // computes times from a headcount that isn't there.
  const [genderFailedKey, setGenderFailedKey] = useState<string | null>(null);

  // Which branches can take online bookings at all, so the location step can disable the ones that
  // can't (all days off, no hours set, no rooms) instead of leading to empty days. Only read when
  // there is a location step to show. A branch we couldn't read stays choosable.
  // ZMKT-59: seeded from the server's read when it has them (no browser reads), else read below.
  const [branchStatus, setBranchStatus] = useState<Record<string, Bookability>>(() =>
    seed?.branchInfo ? Object.fromEntries(Object.entries(seed.branchInfo).map(([id, i]) => [id, i.bookability])) : {}
  );
  // Each branch's hours for the location list, from the same place (null = couldn't be read).
  const [branchHours, setBranchHours] = useState<Record<string, BranchHours | null>>(() =>
    seed?.branchInfo ? Object.fromEntries(Object.entries(seed.branchInfo).map(([id, i]) => [id, i.hours])) : {}
  );
  const seededBranchInfo = Boolean(seed?.branchInfo);

  // Org settings (enableRooms) and branches, once per provider while the drawer is open.
  useEffect(() => {
    if (!active || !open || !orgSlug || seed) return;
    let cancelled = false;
    // Branches are looked up by org_id, which this also resolves from the slug.
    fetchEngineOrg(orgSlug).then((org) => {
      if (cancelled) return;
      setOrgLoaded(true);
      if (!org) {
        setBranchesLoaded(true);
        return;
      }
      setEnableRooms(org.enableRooms);
      setShowStaffSelection(org.showStaffSelection);
      setEnableStaffRatings(org.enableStaffRatings);
      // The studio's own word for staff ("Therapist"…) is not used in headings: the step is "Professional".
      setStaffLabel(org.staffLabel);
      fetchEngineBranches(org.id).then((rows) => {
        if (cancelled) return;
        setBranches(rows);
        setBranchesLoaded(true);
        // Auto-select only when unambiguous — same reasoning as book-spa's own
        // provider-profile-flow/index.jsx:104-120: silently picking the first of several
        // branches risks a customer booking the wrong location with no way to tell.
        const only = initialBranch(rows);
        if (only) setSelectedBranch(only);
      });
    });
    return () => {
      cancelled = true;
    };
  }, [active, open, orgSlug, seed]);

  // Its own read: the server's seed skips the org read above. Only the booking pages ask (withStaff); off on any error.
  useEffect(() => {
    if (!active || !open || !orgSlug || !withStaff) return;
    let cancelled = false;
    fetchEngineOnlineBooking(orgSlug).then(
      (v) => {
        if (cancelled) return;
        setMaxServices(v.maxServices);
        setCancelCutoffHours(v.cancelCutoffHours ?? null);
        setRescheduleCutoffHours(v.rescheduleCutoffHours ?? null);
      },
      () => !cancelled && setMaxServices(1)
    );
    return () => {
      cancelled = true;
    };
  }, [active, open, orgSlug, withStaff]);

  useEffect(() => {
    if (!active || !open || branches.length < 2 || seededBranchInfo) return;
    let cancelled = false;
    Promise.all(
      branches.map(async (b) => {
        const [hours, roomCount] = await Promise.all([fetchEngineBranchHours(b.id), fetchEngineRoomCount(b.id)]);
        return { id: b.id, hours, status: branchBookability({ hours, roomCount, enableRooms }) };
      })
    ).then((rows) => {
      if (cancelled) return;
      setBranchStatus(Object.fromEntries(rows.map((r) => [r.id, r.status])));
      setBranchHours(Object.fromEntries(rows.map((r) => [r.id, r.hours])));
    });
    return () => {
      cancelled = true;
    };
  }, [active, open, branches, enableRooms, seededBranchInfo]);

  // Branch-scoped services, whenever the branch changes.
  useEffect(() => {
    if (!active || !orgSlug || !selectedBranch || seed) return;
    let cancelled = false;
    fetchEngineBranchServices(orgSlug, selectedBranch.id).then((rows) => {
      if (cancelled) return;
      setServices(rows);
      setServicesLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [active, orgSlug, selectedBranch, seed]);

  // Rooms + bookings + closed ranges for the branch's effective advance-booking window — fetched
  // once per branch + chosen service (ZMKT-52), not per date click, mirroring book-spa's own DateTimeSelection.jsx.
  const advanceBookingDays = selectedBranch?.advanceBookingDays ?? 30;
  const staffOn = withStaff && showStaffSelection;
  const availServiceId = availabilityFor?.serviceId ?? null;
  const availDuration = availabilityFor?.durationMinutes ?? null;
  const availabilityKey = availabilityKeyFor(selectedBranch?.id ?? null, availServiceId, availDuration);
  // A failed headcount is a failed availability read, for the chosen service only, and only where times are
  // computed from it: with professionals to choose from, the slot code filters by them instead. The drawer
  // (no withStaff) always computes from the headcount, whatever the studio's setting.
  const chosenKey = `${selectedBranch?.id}:${availServiceId}`;
  const byProfessional = staffOn && therapistsKey === chosenKey && therapists.length > 0;
  const genderFailed = !byProfessional && genderFailedKey === chosenKey;
  const availabilityLoaded = !genderFailed && availabilityMatches(availabilityKey, loadedAvailabilityKey);
  useEffect(() => {
    const key = availabilityKeyFor(selectedBranch?.id ?? null, availServiceId, availDuration);
    if (!active || !selectedBranch || !key) return;
    let cancelled = false;
    // Kathmandu's date, not the UTC date: the studio's days run on Kathmandu time.
    const start = getNepalToday();
    const [y, m, d] = start.split("-").map(Number);
    const end = new Date(Date.UTC(y, m - 1, d + advanceBookingDays)).toISOString().slice(0, 10);
    Promise.all([
      fetchEngineAvailabilityWindow(selectedBranch.id, start, end, { serviceId: availServiceId, durationMinutes: availDuration }),
      fetchEngineClosedRanges(selectedBranch.id, start, end),
      fetchEngineBranchHours(selectedBranch.id),
      // In parallel with the branch's own range: no waterfall.
      staffOn && orgSlug ? fetchEngineTherapistWindow(orgSlug, selectedBranch.id, start, end) : Promise.resolve(null),
    ]).then(([window, ranges, branchHours, busy]) => {
      if (cancelled) return;
      if (!window || !ranges || !branchHours) {
        setLoadedAvailabilityKey(null);
        setAvailabilityFailed(true);
        return;
      }
      setAvailabilityFailed(false);
      setRooms(window.rooms);
      setBookings(window.bookings);
      setNoStaffStarts(window.noStaffStarts);
      setClosedRanges(ranges);
      setHours(branchHours);
      setTherapistWindow(busy);
      setLoadedAvailabilityKey(key);
      setAvailabilityVersion((v) => v + 1);
    });
    return () => {
      cancelled = true;
    };
    // refreshTick: asked to load again (a booking was refused, so the times shown may be stale).
  }, [active, selectedBranch, availServiceId, availDuration, advanceBookingDays, staffOn, orgSlug, refreshTick]);

  /** Who can do this service at the selected branch, in the studio's own order. Loaded early (while still on Services). */
  const therapistRequests = useRef(createLatestRequest());
  // A different branch: nothing asked for the old one applies any more.
  useEffect(() => {
    const requests = therapistRequests.current;
    return () => requests.invalidate();
  }, [selectedBranch]);
  const loadTherapists = useCallback(
    async (serviceId: string) => {
      if (!orgSlug || !selectedBranch) return;
      const token = therapistRequests.current.begin();
      const key = `${selectedBranch.id}:${serviceId}`;
      setTherapistsFailedKey(null);
      const rows = await fetchEngineTherapists(orgSlug, selectedBranch.id, [serviceId]);
      // Last request wins: a slow answer for an earlier service (or branch) must not replace this one's.
      if (!therapistRequests.current.isLatest(token)) return;
      if (rows === null) {
        setTherapistsFailedKey(key);
        return;
      }
      setTherapists(rows);
      setTherapistsKey(key);
    },
    [orgSlug, selectedBranch]
  );

  const pickBranch = useCallback((branch: EngineBranch) => setSelectedBranch(branch), []);

  /** Fetches the gender-eligible headcount for one service at the selected branch. */
  const genderRequests = useRef(createLatestRequest());
  useEffect(() => {
    const requests = genderRequests.current;
    return () => requests.invalidate();
  }, [selectedBranch]);
  const loadGenderCounts = useCallback(
    async (serviceId: string) => {
      if (!orgSlug || !selectedBranch) return;
      const token = genderRequests.current.begin();
      const counts = await fetchEngineGenderHeadcount(orgSlug, selectedBranch.id, serviceId);
      // Last request wins, as for the staff list: a slow answer for an earlier service is dropped.
      if (!genderRequests.current.isLatest(token)) return;
      const key = `${selectedBranch.id}:${serviceId}`;
      if (counts === null) {
        setGenderFailedKey(key);
        return;
      }
      setGenderFailedKey(null);
      setGenderCounts(counts);
      setGenderCountsKey(key);
    },
    [orgSlug, selectedBranch]
  );

  const refreshAvailability = useCallback(() => {
    setAvailabilityFailed(false);
    setRefreshTick((t) => t + 1);
    if (genderFailed && availServiceId) loadGenderCounts(availServiceId);
  }, [genderFailed, availServiceId, loadGenderCounts]);

  const needsLocationStep = active && shouldAskForLocation(branchesLoaded, branches.length, Boolean(selectedBranch));

  return useMemo(
    () => ({
      active,
      maxServices,
      cancelCutoffHours,
      rescheduleCutoffHours,
      enableRooms,
      orgLoaded,
      showStaffSelection,
      enableStaffRatings,
      staffLabel,
      therapists,
      therapistsKey,
      therapistsFailedKey,
      therapistWindow,
      availabilityVersion,
      refreshAvailability,
      loadTherapists,
      branches,
      branchesLoaded,
      selectedBranch,
      pickBranch,
      needsLocationStep,
      services,
      servicesLoaded,
      rooms,
      bookings,
      noStaffStarts,
      closedRanges,
      hours,
      availabilityLoaded,
      availabilityFailed: availabilityFailed || genderFailed,
      advanceBookingDays,
      genderCounts,
      genderCountsKey,
      loadGenderCounts,
      branchStatus,
      branchHours,
    }),
    [
      active,
      maxServices,
      cancelCutoffHours,
      rescheduleCutoffHours,
      enableRooms,
      orgLoaded,
      showStaffSelection,
      enableStaffRatings,
      staffLabel,
      therapists,
      therapistsKey,
      therapistsFailedKey,
      therapistWindow,
      availabilityVersion,
      refreshAvailability,
      loadTherapists,
      branches,
      branchesLoaded,
      selectedBranch,
      pickBranch,
      needsLocationStep,
      services,
      servicesLoaded,
      rooms,
      bookings,
      noStaffStarts,
      closedRanges,
      hours,
      availabilityLoaded,
      availabilityFailed,
      genderFailed,
      advanceBookingDays,
      genderCounts,
      genderCountsKey,
      loadGenderCounts,
      branchStatus,
      branchHours,
    ]
  );
}
