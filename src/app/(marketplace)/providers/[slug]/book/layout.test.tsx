import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const redirect = vi.fn((to: string) => {
  throw new Error(`REDIRECT:${to}`);
});
const notFound = vi.fn(() => {
  throw new Error("NOT_FOUND");
});
vi.mock("next/navigation", () => ({ redirect: (t: string) => redirect(t), notFound: () => notFound() }));
vi.mock("@/components/layout/site-nav", () => ({ SiteNav: () => null }));
vi.mock("@/components/layout/footer", () => ({ Footer: () => null }));
vi.mock("@/components/booking/book-hero", () => ({ BookHero: () => null }));
vi.mock("@/components/booking/flow", () => ({ BookFlow: () => null }));
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: () => true }));
const loadLiveServices = vi.fn();
const applyLive = vi.fn();
vi.mock("@/lib/booking/load-provider", () => ({
  loadLiveServices: (...a: unknown[]) => loadLiveServices(...a),
  applyLive: (...a: unknown[]) => applyLive(...a),
  liveServicesCacheNote: () => "miss",
}));
const getProvider = vi.fn();
vi.mock("@/lib/providers-data", () => ({ getProvider: (...a: unknown[]) => getProvider(...a) }));
const status = vi.fn();
vi.mock("@/lib/booking/studio-status", async () => ({
  getProviderBookingStatus: (...a: unknown[]) => status(...a),
  isBookable: (s: { status: string }) => s.status === "live",
  studioStatusCacheState: () => "miss",
}));

import BookLayout from "./layout";

const LIVE = { services: [], serviceCategories: [], fromPrice: 0, branchHours: null };

const run = () =>
  BookLayout({ children: null, params: Promise.resolve({ slug: "nuad" }) } as unknown as Parameters<typeof BookLayout>[0]);

beforeEach(() => {
  redirect.mockClear();
  applyLive.mockReset();
  loadLiveServices.mockReset().mockResolvedValue(LIVE);
  getProvider.mockReset().mockResolvedValue({ slug: "nuad", engineProviderId: "nuad-org" });
});

/** The props BookFlow was given, found in the layout's returned element tree. */
function bookFlowProps(node: unknown): Record<string, unknown> | null {
  if (!node || typeof node !== "object") return null;
  const el = node as { props?: Record<string, unknown> };
  if (el.props && "seed" in el.props) return el.props;
  const kids = el.props?.children;
  for (const k of Array.isArray(kids) ? kids : [kids]) {
    const found = bookFlowProps(k);
    if (found) return found;
  }
  return null;
}

describe("the server's seed reaches the booking steps (ZMKT-55)", () => {
  it("live: BookFlow gets the live read's seed", async () => {
    const seed = { org: { id: "o" }, branches: [], excludedByBranch: {}, services: [], links: null };
    loadLiveServices.mockResolvedValue({ ...LIVE, seed });
    status.mockResolvedValue({ status: "live", phone: null });
    expect(bookFlowProps(await run())?.seed).toBe(seed);
  });
  it("live but no live read: BookFlow gets no seed (the steps read from the browser)", async () => {
    loadLiveServices.mockResolvedValue(null);
    status.mockResolvedValue({ status: "live", phone: null });
    expect(bookFlowProps(await run())?.seed).toBeNull();
  });
});

describe("booking pages are for live studios only", () => {
  it("live → the page renders with the live services applied", async () => {
    status.mockResolvedValue({ status: "live", phone: null });
    await expect(run()).resolves.toBeTruthy();
    expect(applyLive).toHaveBeenCalledWith(expect.objectContaining({ slug: "nuad" }), LIVE);
  });
  it.each(["not_live", "not_found", "error"])("%s → redirected to the studio page, live services not applied", async (s) => {
    status.mockResolvedValue({ status: s, phone: null });
    await expect(run()).rejects.toThrow("REDIRECT:/providers/nuad");
    expect(applyLive).not.toHaveBeenCalled();
  });
});

describe("status and live services are read at the same time (ZMKT-41)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const after = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));

  it("live: total ≈ the slower read (300ms), not the sum (500ms)", async () => {
    status.mockImplementation(() => after(300, { status: "live", phone: null }));
    loadLiveServices.mockImplementation(() => after(200, LIVE));
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    let done = false;
    const p = run().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(299);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
    // The [timing] line still names both steps, with the hit/miss notes.
    const line = String(log.mock.calls.find((c) => String(c[0]).startsWith("[timing] book "))?.[0]);
    expect(line).toMatch(/status=\d+ms\(miss\)/);
    expect(line).toMatch(/liveServices=\d+ms\(miss\)/);
    log.mockRestore();
  });

  it("not live: the redirect doesn't wait for the services read", async () => {
    status.mockImplementation(() => after(100, { status: "not_live", phone: null }));
    loadLiveServices.mockImplementation(() => after(2000, LIVE));
    vi.spyOn(console, "log").mockImplementation(() => {});
    let err: unknown = null;
    const p = run().catch((e) => (err = e));
    await vi.advanceTimersByTimeAsync(100);
    await p;
    expect(String(err)).toContain("REDIRECT:/providers/nuad");
    await vi.advanceTimersByTimeAsync(2000);
  });
});
