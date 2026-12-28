import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
const { C } = vi.hoisted(() => ({ C: () => null }));
vi.mock("@/components/layout/site-nav", () => ({ SiteNav: C }));
vi.mock("@/components/layout/footer", () => ({ Footer: C }));
vi.mock("@/components/provider/provider-shell", () => ({ ProviderShell: C }));
vi.mock("@/components/provider/hero", () => ({ ProviderHero: C }));
vi.mock("@/components/provider/studio-header", () => ({ StudioHeader: C }));
vi.mock("@/components/provider/booking-card", () => ({ BookingCard: C, MobileBookBar: C }));
vi.mock("@/components/provider/tab-bar", () => ({ TabBar: C }));
vi.mock("@/components/provider/services-section", () => ({ ServicesSection: C }));
vi.mock("@/components/provider/reviews-section", () => ({ ReviewsSection: C }));
vi.mock("@/components/provider/look-inside", () => ({ LookInside: C }));
vi.mock("@/components/provider/studio-history", () => ({ StudioHistory: C }));
vi.mock("@/components/provider/sections", () => ({ Amenities: C, Breadcrumb: C, Location: C, Overview: C, Policies: C }));
vi.mock("@/components/provider/related-providers", () => ({ RelatedProviders: C }));
const getProvider = vi.fn();
vi.mock("@/lib/providers-data", () => ({
  getProvider: (...a: unknown[]) => getProvider(...a),
  getRelatedProviders: async () => [],
}));
const loadLiveServices = vi.fn();
const applyLive = vi.fn();
vi.mock("@/lib/booking/load-provider", () => ({
  loadLiveServices: (...a: unknown[]) => loadLiveServices(...a),
  applyLive: (...a: unknown[]) => applyLive(...a),
  liveServicesCacheNote: () => "hit",
}));
const status = vi.fn();
vi.mock("@/lib/booking/studio-status", () => ({
  getProviderBookingStatus: (...a: unknown[]) => status(...a),
  studioStatusCacheState: () => "miss",
}));

import ProviderPage, { generateMetadata } from "./page";

const LIVE = { services: [], serviceCategories: [], fromPrice: 0, branchHours: null };
const after = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));

const run = () =>
  ProviderPage({ params: Promise.resolve({ slug: "nuad" }), searchParams: Promise.resolve({}) } as unknown as Parameters<typeof ProviderPage>[0]);

let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_ENGINE_BOOKING", "on");
  vi.useFakeTimers();
  applyLive.mockReset();
  getProvider.mockReset().mockResolvedValue({ slug: "nuad", name: "Nuad", city: "Kathmandu", engineProviderId: "nuad-org" });
  log = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  log.mockRestore();
});

describe("studio page reads status and live services at the same time (ZMKT-41)", () => {
  it("live: total ≈ the slower read (300ms), not the sum (500ms), and services are applied", async () => {
    status.mockImplementation(() => after(300, { status: "live", phone: null }));
    loadLiveServices.mockImplementation(() => after(200, LIVE));
    let done = false;
    const p = run().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(299);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(done).toBe(true);
    expect(applyLive).toHaveBeenCalledWith(expect.objectContaining({ slug: "nuad" }), LIVE);
    const line = String(log.mock.calls.find((c) => String(c[0]).startsWith("[timing] studio "))?.[0]);
    expect(line).toMatch(/status=\d+ms\(miss\)/);
    expect(line).toMatch(/liveServices=\d+ms\(hit\)/);
  });

  it.each(["not_live", "not_found", "error"])("%s: live services not applied, page doesn't wait for them", async (s) => {
    status.mockImplementation(() => after(100, { status: s, phone: null }));
    loadLiveServices.mockImplementation(() => after(2000, LIVE));
    let done = false;
    const p = run().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(100);
    await p;
    expect(done).toBe(true);
    expect(applyLive).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
  });
});

describe("bookX says the studio has no services (ZMKT-185)", () => {
  const stored = () => ({
    slug: "nuad", name: "Nuad", modality: "Massage", location: "Thamel", city: "Kathmandu", engineProviderId: "nuad-org", intro: [],
    services: [{ id: "old", name: "Old Massage", price: 900 }], serviceCategories: ["Old"], fromPrice: 900,
  });
  beforeEach(() => {
    getProvider.mockResolvedValue(stored());
    status.mockResolvedValue({ status: "live", phone: null });
    applyLive.mockImplementation((p, live) => live && Object.assign(p, live));
  });
  const page = async () => {
    const el = (await run()) as unknown as { props: { availability: unknown; children: unknown } };
    return { availability: el.props.availability, html: JSON.stringify(el.props.children) };
  };
  const meta = async () => (await generateMetadata({ params: Promise.resolve({ slug: "nuad" }) } as unknown as Parameters<typeof generateMetadata>[0])).description;

  it("no Book state, and no old service in the structured data or the search description", async () => {
    loadLiveServices.mockResolvedValue(LIVE);
    const { availability, html } = await page();
    expect(availability).toEqual({ state: "no_services" });
    expect(html).not.toContain("Old Massage");
    getProvider.mockResolvedValue(stored());
    expect(await meta()).toBe("Nuad is a massage in Thamel.");
  });

  it("a failed read is not that: the stored copy and booking stay, as before", async () => {
    loadLiveServices.mockResolvedValue(null);
    const { availability, html } = await page();
    expect(availability).toEqual({ state: "live" });
    expect(html).toContain("Old Massage");
    getProvider.mockResolvedValue(stored());
    expect(await meta()).toContain("It offers Old.");
  });

  it("ZMKT-106: online booking switched off shows the booking-off state, not Book buttons", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENGINE_BOOKING", "");
    loadLiveServices.mockResolvedValue(null);
    expect((await page()).availability).toEqual({ state: "unavailable" });
  });
});
