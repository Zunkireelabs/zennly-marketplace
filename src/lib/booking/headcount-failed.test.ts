import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ZMKT-97: staff choice off, and the staff-count read fails. Both flows must say the times couldn't load,
 * never compute them from "no staff". The real hooks run here, on a small stand-in for React's own
 * (no DOM or hook-testing library in this repo).
 */
const react = vi.hoisted(() => {
  type Slot = { value?: unknown; deps?: unknown[]; cleanup?: void | (() => void) };
  let slots: Slot[] = [];
  let i = 0;
  let effects: (() => void)[] = [];
  const same = (a?: unknown[], b?: unknown[]) => !!a && !!b && a.every((v, k) => Object.is(v, b[k]));
  const slot = () => (slots[i++] ??= {});
  const useMemo = <T>(make: () => T, deps: unknown[]) => {
    const s = slot();
    if (!same(s.deps, deps)) Object.assign(s, { deps, value: make() });
    return s.value as T;
  };
  return {
    useMemo,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useCallback: <T>(fn: T, deps: unknown[]) => useMemo(() => fn, deps),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useRef: <T>(current: T) => useMemo(() => ({ current }), []),
    useState: <T>(initial: T | (() => T)) => {
      const s = slot();
      if (!("value" in s)) s.value = typeof initial === "function" ? (initial as () => T)() : initial;
      const set = (v: T | ((old: T) => T)) => {
        s.value = typeof v === "function" ? (v as (old: T) => T)(s.value as T) : v;
      };
      return [s.value as T, set] as const;
    },
    useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
      const s = slot();
      if (same(s.deps, deps)) return;
      s.deps = deps;
      effects.push(() => {
        s.cleanup?.();
        s.cleanup = effect();
      });
    },
    reset() {
      slots = [];
      effects = [];
    },
    /** Renders, runs effects and lets their reads answer, a few times over, then returns the last render. */
    async settle<T>(hook: () => T): Promise<T> {
      for (let pass = 0; pass < 8; pass++) {
        i = 0;
        hook();
        effects.splice(0).forEach((run) => run());
        await new Promise((r) => setTimeout(r));
      }
      i = 0;
      return hook();
    },
  };
});
vi.mock("react", () => react);

const branch = { id: "b1", advanceBookingDays: 3, onlineBookingCapacity: null };
const hours = { weekly: [], openTime: "09:00:00", closeTime: "17:00:00" };
const headcount = vi.fn();
let staffChoice = false;
let therapists: { id: string }[] = [];
vi.mock("./engine-data", () => ({
  fetchEngineOrg: async () => ({ id: "o", enableRooms: false, showStaffSelection: staffChoice, enableStaffRatings: false, staffLabel: "Professional" }),
  fetchEngineBranches: async () => [branch],
  fetchEngineOnlineBooking: async () => ({ maxServices: 1 }),
  fetchEngineBranchServices: async () => [],
  fetchEngineAvailabilityWindow: async () => ({ rooms: [], bookings: [], noStaffStarts: new Set() }),
  fetchEngineClosedRanges: async () => [],
  fetchEngineBranchHours: async () => hours,
  fetchEngineTherapists: async () => therapists,
  fetchEngineTherapistWindow: async () => [],
  fetchEngineGenderHeadcount: (...args: unknown[]) => headcount(...args),
}));

import { useVisitTimes } from "@/components/booking/visit-times";
import type { Provider } from "@/lib/providers";
import { getNepalToday } from "./engine-availability";
import { useEngineBooking } from "./use-engine-booking";

beforeEach(() => {
  react.reset();
  headcount.mockReset();
  staffChoice = false;
  therapists = [];
  vi.stubEnv("NEXT_PUBLIC_ENGINE_BOOKING", "on");
});

describe("one service (the booking page and the drawer share this hook)", () => {
  const provider = { engineProviderId: "x-org" } as unknown as Provider;
  const chosen = { serviceId: "s1", durationMinutes: 60 };
  /** What the page and drawer do: ask for the headcount once a branch is in place. The drawer has no withStaff. */
  const run = async (withStaff = true) => {
    const useSubject = () => useEngineBooking(provider, true, withStaff, null, null, chosen);
    const first = await react.settle(useSubject);
    if (withStaff && staffChoice) await first.loadTherapists("s1");
    await first.loadGenderCounts("s1");
    return { engine: await react.settle(useSubject), again: () => react.settle(useSubject) };
  };

  it("failed read: the failed-load state, and no times; Try again reads it again", async () => {
    headcount.mockResolvedValue(null);
    const { engine, again } = await run();
    expect(engine.availabilityFailed).toBe(true);
    expect(engine.availabilityLoaded).toBe(false);

    headcount.mockResolvedValue({ male: 1, female: 0 });
    engine.refreshAvailability();
    const after = await again();
    expect(headcount).toHaveBeenCalledTimes(2);
    expect(after.availabilityFailed).toBe(false);
    expect(after.availabilityLoaded).toBe(true);
    expect(after.genderCounts).toEqual({ male: 1, female: 0 });
  });

  it("staff choice on, professionals to choose from: a failed headcount doesn't stop the times", async () => {
    staffChoice = true;
    therapists = [{ id: "t1" }];
    headcount.mockResolvedValue(null);
    const { engine } = await run();
    expect(engine.availabilityFailed).toBe(false);
    expect(engine.availabilityLoaded).toBe(true);
  });

  it("staff choice on but nobody listed: the headcount decides, so its failure counts", async () => {
    staffChoice = true;
    headcount.mockResolvedValue(null);
    const { engine } = await run();
    expect(engine.availabilityFailed).toBe(true);
  });

  it("the drawer on a staff-choice studio computes from the headcount, so its failure counts", async () => {
    staffChoice = true;
    therapists = [{ id: "t1" }];
    headcount.mockResolvedValue(null);
    const { engine } = await run(false);
    expect(engine.availabilityFailed).toBe(true);
  });

  it("a real 0/0 is an answer: loaded, not failed", async () => {
    headcount.mockResolvedValue({ male: 0, female: 0 });
    const { engine } = await run();
    expect(engine.availabilityFailed).toBe(false);
    expect(engine.availabilityLoaded).toBe(true);
    expect(engine.genderCountsKey).toBe("b1:s1");
  });
});

describe("several services", () => {
  const engine = { showStaffSelection: false, orgLoaded: true, enableRooms: false, selectedBranch: branch } as unknown as ReturnType<typeof useEngineBooking>;
  const rows = [
    { serviceId: "s1", minutes: 60, personId: null },
    { serviceId: "s2", minutes: 30, personId: null },
  ];
  const lists = { s1: [], s2: [] };
  const useSubject = () =>
    useVisitTimes({ engine, orgSlug: "x-org", on: true, branchReady: true, rows, lists, date: getNepalToday(), time: undefined, picking: false, refused: undefined });

  it("one failed read: the failed-load state, and no days; Try again reads them again", async () => {
    headcount.mockImplementation(async (_org, _branch, serviceId) => (serviceId === "s2" ? null : { male: 1, female: 0 }));
    const times = await react.settle(useSubject);
    expect(times.failed).toBe(true);
    expect(times.days).toBeNull();

    headcount.mockResolvedValue({ male: 1, female: 0 });
    times.refresh();
    const after = await react.settle(useSubject);
    expect(headcount).toHaveBeenCalledTimes(4);
    expect(after.failed).toBe(false);
    expect(after.days?.length).toBeGreaterThan(0);
  });

  it("a real 0/0 still means no staff: days, with nothing free", async () => {
    headcount.mockResolvedValue({ male: 0, female: 0 });
    const times = await react.settle(useSubject);
    expect(times.failed).toBe(false);
    expect(times.days?.length).toBeGreaterThan(0);
    expect(times.days?.some((d) => d.slots.some((s) => s.isAvailable))).toBe(false);
  });
});
