import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ZAPP-10: one fake bookX answers both the real booking pages (BookFlow and its hooks) and the app's server
 * function, and the day each shows must be the same. React is a small stand-in (no DOM library in this repo).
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
    createContext: () => ({ Provider: "context" }),
    useContext: () => null,
    Suspense: "suspense",
    useSyncExternalStore: () => null,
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
    async settle<T>(render: () => T): Promise<T> {
      for (let pass = 0; pass < 12; pass++) {
        i = 0;
        render();
        effects.splice(0).forEach((run) => run());
        await new Promise((r) => setTimeout(r));
      }
      i = 0;
      return render();
    },
  };
});
const nav = vi.hoisted(() => ({ search: new URLSearchParams() }));
vi.mock("react", () => react);
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/providers/studio/book/time",
  useRouter: () => ({ push() {}, replace() {} }),
  useSearchParams: () => nav.search,
}));
vi.mock("@/lib/auth", () => ({ auth: {} }));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: null, openLogin() {} }) }));
const getProvider = vi.hoisted(() => vi.fn());
vi.mock("@/lib/providers-data", () => ({ getProvider }));

import { BookFlow } from "@/components/booking/flow";
import type { Provider } from "@/lib/providers";
import { resetLiveServicesCache } from "./engine-live-services";
import { readDayTimes, type TimesQuery } from "./free-times-server";
import { applyLive, loadLiveServices } from "./load-provider";
import { resetStudioStatusCache } from "./studio-status";

const T1 = "11111111-1111-1111-1111-111111111111";
const T2 = "22222222-2222-2222-2222-222222222222";
const TODAY = "2026-12-22";
const TAKEN = "2026-12-23";
const CLOSED = "2026-12-25";
const SUNDAY = "2026-12-27";

type World = {
  staffOn: boolean;
  max: number;
  status: string;
  /** bookX's public_get_open_any_times; null = it can't answer. */
  open: (rows: { therapist_id: string | null }[]) => string[] | null;
  fail: string | null;
};
const everyQuarter = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, "0")}:${String((i % 4) * 15).padStart(2, "0")}`);
let world: World;
const reset = () => (world = { staffOn: true, max: 1, status: "live", open: () => everyQuarter, fail: null });

const service = (id: string, minutes: number, extra = {}) => ({ id, name: id, duration_minutes: minutes, price_npr: 1000, ...extra });
const services = [service("s1", 60), service("s2", 30), service("combo", 90, { is_combo: true }), service("couple", 60, { is_couple: true })];
const branch = { id: "b1", name: "Branch", is_active: true, open_time: "09:00:00", close_time: "18:00:00", online_booking_capacity: null, advance_booking_days: 10, excluded_service_categories: null };

function answer(name: string, args: Record<string, unknown>): unknown {
  const inDates = (date: string) => date >= String(args.p_start_date ?? args.p_start) && date <= String(args.p_end_date ?? args.p_end);
  switch (name) {
    case "organizations":
      return [{ id: "o", name: "Studio", currency: "NPR", settings: { show_staff_selection: world.staffOn }, industries: { enable_rooms: true } }];
    case "branches":
      return [branch];
    case "branch_working_hours":
      return [{ branch_id: "b1", day_of_week: 6, start_time: null, end_time: null, is_day_off: true }];
    case "rooms":
      return [{ id: "r1", capacity: 2, branch_id: "b1" }];
    case "branch_service_links":
      return [];
    case "public_get_bookable_services":
      return services;
    case "public_get_online_booking_settings":
      return { multi_service_bookings: world.max > 1, max_online_services: world.max };
    case "public_get_closed_dates":
      return [CLOSED].filter(inDates).map((closed_date) => ({ closed_date }));
    case "public_check_branch_bookings_range":
      return [
        ...[TODAY, TAKEN].map((booking_date) => ({ booking_date, start_time: "14:00:00", duration_minutes: 60, room_id: "r1", therapist_gender: "female", counts_as_online_capacity: true })),
        { booking_date: TAKEN, start_time: "14:00:00", duration_minutes: 60, room_id: "r1", therapist_gender: "male", counts_as_online_capacity: true },
        ...(args.p_service_id ? [{ booking_date: TAKEN, start_time: "16:00:00", source: "no_staff" }] : []),
      ].filter((r) => inDates(r.booking_date));
    case "public_check_therapist_bookings_range":
      return [
        { therapist_id: T1, busy_date: TAKEN, start_time: "09:00:00", duration_minutes: 240 },
        { therapist_id: T2, busy_date: TAKEN, start_time: "15:00:00", duration_minutes: 60 },
      ].filter((r) => inDates(r.busy_date));
    case "public_get_bookable_therapists":
      return [{ id: T1, name: "A" }, { id: T2, name: "B" }];
    case "public_get_service_eligible_gender_headcount":
      return [{ male_count: 1, female_count: 1 }];
    case "public_get_open_any_times": {
      const times = world.open(args.p_rows as { therapist_id: string | null }[]);
      return times ? { success: true, times } : { success: false };
    }
    default:
      throw new Error(`unknown bookX read ${name}`);
  }
}

vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  const name = url.pathname.split("/").pop()!;
  if (name === "marketplace-customer-lookup") {
    return Response.json({ status: world.status }, { status: world.fail === "status" ? 500 : 200 });
  }
  if (world.fail === name) return Response.json({ message: "down" }, { status: 500 });
  const args = init?.body ? JSON.parse(String(init.body)) : {};
  const out = answer(name, args);
  const single = new Headers(init?.headers).get("accept")?.includes("pgrst.object");
  return Response.json(single ? (out as unknown[])[0] : out);
});

beforeEach(() => {
  reset();
  clearCaches();
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${TODAY}T06:00:00Z`) }); // 11:45 in Nepal
  vi.stubEnv("NEXT_PUBLIC_ENGINE_BOOKING", "on");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://bookx.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
  vi.stubEnv("BOOK_SPA_FUNCTIONS_URL", "https://bookx.test/functions/v1");
  vi.stubEnv("BOOK_SPA_MARKETPLACE_SECRET", "test");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  getProvider.mockReset();
  getProvider.mockImplementation(async (slug: string) => (slug === "studio" ? provider() : slug === "demo" ? { ...provider(), engineProviderId: undefined } : undefined));
});

function clearCaches() {
  resetLiveServicesCache();
  resetStudioStatusCache();
}
const provider = () => ({ slug: "studio", name: "Studio", engineProviderId: "x-org", services: [] }) as unknown as Provider;

/** What the Time step shows for this URL, from the real booking pages. */
async function website(query: TimesQuery) {
  react.reset();
  const p = provider();
  const live = (await loadLiveServices(p))!;
  applyLive(p, live);
  nav.search = new URLSearchParams({ branch: query.branch, service: query.services.join(","), date: query.date });
  if (query.staff.length) nav.search.set("staff", query.staff.join(","));
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const keyed = (BookFlow({ provider: p, seed: live.seed, children: null }) as any).props.children;
  const inner = keyed.type(keyed.props);
  const flow = (await react.settle(() => (inner.type as any)(inner.props))) as any;
  const { visit } = flow.props.value;
  const days = visit.on ? visit.times.days : flow.props.value.days;
  expect(visit.on).toBe(world.max > 1);
  expect(visit.times.checking && visit.on).toBeFalsy();
  const day = days.find((d: any) => d.date === query.date);
  return {
    closed: day.isClosed,
    closedReason: day.closedReason,
    times: day.slots.filter((s: any) => s.isAvailable).map((s: any) => s.time24),
    smartTip: visit.on && !day.isClosed ? (visit.times.tips.get(query.date) ?? null) : null,
  };
}

const ask = (over: Partial<TimesQuery> = {}): TimesQuery => ({ slug: "studio", branch: "b1", date: TAKEN, services: ["s1"], staff: [], ...over });

async function server(query: TimesQuery) {
  const result = await readDayTimes(query);
  if (!result.ok) throw new Error(`${result.status} ${result.code}`);
  const { closed, closedReason, times, smartTip } = result.data;
  return { closed, closedReason, times, smartTip };
}

describe("same answer as the website", () => {
  const dates = [TODAY, TAKEN, CLOSED, SUNDAY, "2027-01-01"];
  const picks = [
    { services: ["s1"], staff: [[], ["any"], [T1], [T2]] },
    { services: ["s1", "s2"], staff: [[], ["any"], [T1], [T1, T2], [T2, "any"]] },
  ];
  const openAnswers: Record<string, World["open"]> = {
    all: () => everyQuarter,
    some: () => ["09:00", "12:00", "13:00", "17:00"],
    // Lists our starts for the chosen rows, but none for the rows a tip switches to.
    "tip refused": (rows) => (rows[0].therapist_id === null ? ["12:00"] : everyQuarter),
    none: () => null,
  };
  for (const staffOn of [true, false])
    for (const max of [1, 3])
      for (const [openName, open] of Object.entries(openAnswers))
        it(`staff choice ${staffOn ? "on" : "off"}, max ${max}, open times: ${openName}`, async () => {
          Object.assign(world, { staffOn, max, open });
          for (const { services, staff } of picks) {
            if (services.length > max) continue;
            for (const who of staff)
              for (const date of dates) {
                const query = ask({ services, staff: who, date });
                expect(await server(query), JSON.stringify(query)).toEqual(await website(query));
              }
          }
        });

  it("the fixtures really do produce taken times, a closed day, past times and a Smart tip", async () => {
    const taken = await server(ask());
    expect(taken.times.length).toBeGreaterThan(0);
    expect(taken.times).not.toContain("14:00");
    expect(await server(ask({ date: CLOSED }))).toMatchObject({ closed: true, closedReason: "closed-date", times: [] });
    expect(await server(ask({ date: SUNDAY }))).toMatchObject({ closed: true, closedReason: "day-off" });
    expect((await server(ask({ date: TODAY }))).times[0] > "11:45").toBe(true);
    world.max = 3;
    clearCaches();
    const visit = ask({ services: ["s1", "s2"], staff: [T1, T2] });
    expect((await server(visit)).smartTip).toMatchObject({ switched: [0] });
    world.open = (rows) => (rows[0].therapist_id === null ? [] : everyQuarter);
    expect((await server(visit)).smartTip).toBeNull();
  });

  it("answers for one day only", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    await server(ask());
    const ranged = spy.mock.calls.map((c) => JSON.parse(String(c[1]?.body ?? "{}"))).filter((b) => b.p_start_date ?? b.p_start);
    expect(ranged.length).toBeGreaterThan(0);
    for (const b of ranged) expect([b.p_start_date ?? b.p_start, b.p_end_date ?? b.p_end]).toEqual([TAKEN, TAKEN]);
    spy.mockRestore();
  });
});

describe("bookX not answering is an error, never an empty day", () => {
  const reads: { read: string; max?: number; staffOn?: boolean; services?: string[] }[] = [
    { read: "status" },
    { read: "public_get_bookable_services" },
    { read: "organizations" },
    { read: "branches" },
    { read: "branch_service_links" },
    { read: "public_get_online_booking_settings" },
    { read: "rooms" },
    { read: "branch_working_hours" },
    { read: "public_get_closed_dates" },
    { read: "public_check_branch_bookings_range" },
    { read: "public_check_therapist_bookings_range" },
    { read: "public_get_bookable_therapists" },
    { read: "public_get_service_eligible_gender_headcount", staffOn: false },
  ];
  const all = [1, 3].flatMap((max) => reads.map((r) => ({ ...r, max })));
  it.each(all)("$read fails (max $max)", async ({ read, max, staffOn = true }) => {
    Object.assign(world, { max, staffOn, fail: read });
    expect(await readDayTimes(ask())).toEqual({ ok: false, status: 503, code: "UNAVAILABLE" });
  });

  it("the couple services can't be read, with two services picked", async () => {
    world.max = 3;
    const real = globalThis.fetch;
    let asked = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      // The first read of this list is the studio's services; the second asks which are couple services.
      if (String(input).endsWith("public_get_bookable_services") && ++asked === 2) return Promise.resolve(Response.json({}, { status: 500 }));
      return real(input, init);
    });
    expect(await readDayTimes(ask({ services: ["s1", "s2"] }))).toMatchObject({ status: 503 });
    vi.mocked(globalThis.fetch).mockRestore();
  });

  it("no answer about open Any times keeps our own starts, as the website does", async () => {
    world.max = 3;
    const listed = await server(ask());
    clearCaches();
    world.fail = "public_get_open_any_times";
    expect(await server(ask())).toEqual(listed);
  });
});

describe("refused requests", () => {
  const cases: [string, Partial<TimesQuery>, number, Partial<World>?][] = [
    ["unknown studio", { slug: "nope" }, 404],
    ["demo studio", { slug: "demo" }, 404],
    ["studio not live", {}, 404, { status: "not_live" }],
    ["branch that isn't the studio's", { branch: "b9" }, 404],
    ["service that isn't the studio's", { services: ["s9"] }, 404],
    ["no branch", { branch: "" }, 400],
    ["no service", { services: [] }, 400],
    ["the same service twice", { services: ["s1", "s1"] }, 400, { max: 3 }],
    ["more services than the studio takes", { services: ["s1", "s2"] }, 400],
    ["more than a max of 2", { services: ["s1", "s2", "combo"] }, 400, { max: 2 }],
    ["a combo with another", { services: ["s1", "combo"] }, 400, { max: 3 }],
    ["a couple service with another", { services: ["couple", "s1"] }, 400, { max: 3 }],
    ["someone who can't do the service", { staff: ["33333333-3333-3333-3333-333333333333"] }, 400],
    ["someone who can't do one of them", { services: ["s1", "s2"], staff: [T1, "nobody"] }, 400, { max: 3 }],
    ["more people than services", { staff: [T1, T2] }, 400],
    ["a day before today", { date: "2026-12-21" }, 400],
    ["a day past the window", { date: "2027-01-02" }, 400],
    ["a date that isn't one", { date: "2026-12-32" }, 400],
  ];
  it.each(cases)("%s", async (_name, over, status, change = {}) => {
    Object.assign(world, change);
    expect(await readDayTimes(ask(over))).toMatchObject({ ok: false, status });
  });
});

describe("the route", () => {
  const call = async (query: string) => {
    const { GET } = await import("@/app/(marketplace)/api/app/v1/studios/[slug]/times/route");
    const { NextRequest } = await import("next/server");
    return GET(new NextRequest(`http://localhost/api/app/v1/studios/studio/times?${query}`), { params: Promise.resolve({ slug: "studio" }) });
  };

  it.each([undefined, "", "off", "ON", "true"])("switch %s: refused before anything is read", async (value) => {
    vi.stubEnv("APP_API_ENABLED", value);
    const res = await call(`branch=b1&date=${TAKEN}&service=s1`);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, code: "APP_API_OFF" });
    expect(getProvider).not.toHaveBeenCalled();
  });

  it("switch on: repeated service and staff in order, not stored", async () => {
    vi.stubEnv("APP_API_ENABLED", "on");
    world.max = 3;
    const res = await call(`branch=b1&date=${TAKEN}&service=s1&service=s2&staff=${T1}&staff=any`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ ok: true, data: { date: TAKEN, minDate: TODAY, maxDate: "2027-01-01", closed: false, closedReason: null } });
  });

  it("switch on: a crash in a read is UNAVAILABLE", async () => {
    vi.stubEnv("APP_API_ENABLED", "on");
    getProvider.mockRejectedValue(new Error("database down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call(`branch=b1&date=${TAKEN}&service=s1`);
    expect(res.status).toBe(503);
  });
});
