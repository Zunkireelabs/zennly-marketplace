import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Provider, Service } from "@/lib/providers";

/* ZAPP-42: the team answer's one time limit and how many price reads are open. The real bookX client runs; only the
   network is faked, so "open" counts requests that haven't answered or been aborted. */

vi.mock("server-only", () => ({}));
vi.mock("@/lib/providers-data", () => ({ getProvider: vi.fn(), getProviders: vi.fn() }));
vi.mock("@/lib/booking/load-provider", () => ({ loadLiveServices: vi.fn(), applyLive: vi.fn() }));
vi.mock("@/lib/booking/studio-status", async (original) => ({
  ...(await original<typeof import("@/lib/booking/studio-status")>()),
  getProviderBookingStatus: vi.fn(),
}));
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: () => true, engineBookingEnabled: () => true }));

import { readEnginePersonPrice } from "@/lib/booking/engine-data";
import { loadLiveServices } from "@/lib/booking/load-provider";
import { getProviderBookingStatus } from "@/lib/booking/studio-status";
import { getProvider } from "@/lib/providers-data";
import { appTeam } from "./studios";

const ids = Array.from({ length: 10 }, (_, i) => `s${i}`);
const services: Service[] = ids.map((id) => ({ id, name: id, category: "Massage", durations: [60], price: 800, description: "" }));
const people = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));

/** How long each read takes, in ms. */
let takes: { studio: number; status: number; tiered: number; staff: number; price: (person: string) => number };
let open: number;
let mostOpen: number;
/** When each price request was sent, in ms from the call. */
let sent: number[];
let started: number;

const after = <T,>(ms: number, value: T) => new Promise<T>((resolve) => setTimeout(resolve, ms, value));

function network(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const fn = String(url).split("/rpc/")[1].split("?")[0];
  const args = JSON.parse(String(init?.body));
  const isPrice = fn === "service_price_for_therapist";
  const body = fn === "public_get_bookable_services" ? ids.map((id) => ({ id, price_type: "tiered" })) : isPrice ? 1600 : people;
  const ms = fn === "public_get_bookable_services" ? takes.tiered : isPrice ? takes.price(args.p_therapist_id) : takes.staff;
  if (isPrice) {
    sent.push(Date.now() - started);
    mostOpen = Math.max(mostOpen, ++open);
  }
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      init?.signal?.removeEventListener("abort", abort);
      if (isPrice) open--;
    };
    const abort = () => {
      done();
      reject(new Error("aborted"));
    };
    const timer = setTimeout(() => {
      done();
      resolve(new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }));
    }, ms);
    if (init?.signal?.aborted) abort();
    else init?.signal?.addEventListener("abort", abort);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "http://bookx.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "test");
  vi.stubGlobal("fetch", network);
  vi.spyOn(console, "error").mockImplementation(() => {});
  takes = { studio: 100, status: 100, tiered: 100, staff: 100, price: () => 150 };
  open = mostOpen = 0;
  sent = [];
  vi.mocked(getProvider).mockResolvedValue({ slug: "real", engineProviderId: "org", services: [] } as unknown as Provider);
  vi.mocked(getProviderBookingStatus).mockImplementation(() => after(takes.status, { status: "live", phone: null }));
  vi.mocked(loadLiveServices).mockImplementation(() =>
    after(takes.studio, {
      services,
      serviceCategories: ["Massage"],
      fromPrice: 800,
      branchHours: null,
      branchDetails: [],
      seed: { org: { showStaffSelection: true, enableStaffRatings: false }, branches: [{ id: "b" }], excludedByBranch: {}, services: ids.map((id) => ({ id, category: "Massage", isCombo: false })), links: [], branchInfo: null } as never,
      cancelCutoffHours: null,
      rescheduleCutoffHours: null,
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The answer and when it came. Then time runs on, so late failures arrive and a stray read would show. */
async function team() {
  started = Date.now();
  let answer: { at: number; result: Awaited<ReturnType<typeof appTeam>> } | undefined;
  void appTeam("real", "b", ids).then((result) => (answer = { at: Date.now() - started, result }));
  await vi.advanceTimersByTimeAsync(60_000);
  if (!answer) throw new Error("no answer");
  return answer;
}
const prices = ({ result }: Awaited<ReturnType<typeof team>>) => {
  if (!result.ok) throw new Error(result.code);
  return result.data.services.flatMap((s) => s.professionals.map((p) => p.price));
};

describe("the team answer's one time limit (ZAPP-42)", () => {
  it("a normal-speed large team gets every price, 8 reads at a time", async () => {
    const answer = await team();
    expect(prices(answer)).toEqual(Array(200).fill(1600));
    expect(answer.at).toBeLessThan(6000);
    expect(mostOpen).toBe(8);
  });

  it.each(["studio", "status", "staff"] as const)("slow %s: unavailable at 6 s, no team and no price read", async (step) => {
    takes[step] = 30_000;
    const answer = await team();
    expect(answer.result).toEqual({ ok: false, status: 503, code: "UNAVAILABLE" });
    expect(answer.at).toBeLessThanOrEqual(6000);
    expect(sent).toEqual([]);
  });

  it("slow tiered list: the people, with nothing said about prices", async () => {
    takes.tiered = 30_000;
    const answer = await team();
    expect(answer.at).toBeLessThanOrEqual(6000);
    expect(answer.result).toMatchObject({ ok: true, data: { pricedByPerson: null } });
    expect(prices(answer)).toEqual(Array(200).fill(null));
  });

  it("slow prices: answered at 6 s, unread prices null, never more than 8 requests open, none sent late", async () => {
    takes.price = () => 30_000;
    const answer = await team();
    expect(answer.at).toBeLessThanOrEqual(6000);
    expect(prices(answer)).toEqual(Array(200).fill(null));
    expect(mostOpen).toBe(8);
    expect(sent).toHaveLength(24); // 8 at 0.1 s, 2.6 s and 5.1 s; an aborted read gets no second try
    expect(Math.max(...sent)).toBeLessThan(6000);
    expect(open).toBe(0);
  });

  it("one slow person doesn't hold the others", async () => {
    takes.price = (person) => (person === "p0" ? 30_000 : 50);
    const answer = await team();
    expect(prices(answer).filter((p) => p === null)).toHaveLength(10);
    expect(prices(answer).filter((p) => p === 1600)).toHaveLength(190);
  });

  it("time used up before the prices: what is left is all they get", async () => {
    takes = { ...takes, studio: 3000, staff: 2900, price: () => 30_000 };
    const answer = await team();
    expect(answer.at).toBeLessThanOrEqual(6000);
    expect(prices(answer)).toEqual(Array(200).fill(null));
    expect(sent).toHaveLength(8);
    expect(open).toBe(0);
  });

  it("the website's own price read has no signal: still 7 s and a second try", async () => {
    takes.price = () => 30_000;
    started = Date.now();
    let value: number | null | undefined;
    void readEnginePersonPrice("s0", "p0").then((v) => (value = v));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(value).toBeNull();
    expect(sent).toEqual([0, 7000]);
  });

  it("a read aborted before it is sent is null, not thrown", async () => {
    const abort = new AbortController();
    abort.abort();
    started = Date.now();
    await expect(readEnginePersonPrice("s0", "p0", abort.signal)).resolves.toBeNull();
    expect(open).toBe(0);
  });
});
