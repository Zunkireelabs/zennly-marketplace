import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const redirect = vi.fn((to: string) => {
  throw new Error(`REDIRECT:${to}`);
});
vi.mock("next/navigation", () => ({ redirect: (t: string) => redirect(t) }));
vi.mock("@/components/booking/location-step", () => ({ LocationStep: () => null }));
const active = vi.fn(() => true);
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: () => active() }));
const loadLiveServices = vi.fn();
vi.mock("@/lib/booking/load-provider", () => ({ loadLiveServices: (...a: unknown[]) => loadLiveServices(...a) }));
const getProvider = vi.fn();
vi.mock("@/lib/providers-data", () => ({ getProvider: (...a: unknown[]) => getProvider(...a) }));
const status = vi.fn();
vi.mock("@/lib/booking/studio-status", () => ({
  getProviderBookingStatus: (...a: unknown[]) => status(...a),
  isBookable: (s: { status: string }) => s.status === "live",
}));

import Page from "./page";

/** ZMKT-55: a one-branch studio goes straight to Services from the server. */
const branch = (id: string) => ({ id, name: id });
const seedWith = (...ids: string[]) => ({ services: [], seed: { org: {}, branches: ids.map(branch), excludedByBranch: {}, services: [], links: null } });
const run = (search: Record<string, string | string[]> = {}) =>
  Page({ params: Promise.resolve({ slug: "sami" }), searchParams: Promise.resolve(search) } as unknown as Parameters<typeof Page>[0]);

beforeEach(() => {
  redirect.mockClear();
  active.mockReturnValue(true);
  getProvider.mockReset().mockResolvedValue({ slug: "sami", engineProviderId: "samis" });
  status.mockReset().mockResolvedValue({ status: "live", phone: null });
  loadLiveServices.mockReset();
});

describe("/book for a one-branch studio (ZMKT-55)", () => {
  it("redirects to Services with the branch", async () => {
    loadLiveServices.mockResolvedValue(seedWith("b1"));
    await expect(run()).rejects.toThrow("REDIRECT:/providers/sami/book/services?branch=b1");
  });

  it("keeps a chosen service", async () => {
    loadLiveServices.mockResolvedValue(seedWith("b1"));
    await expect(run({ service: "s9" })).rejects.toThrow("REDIRECT:/providers/sami/book/services?branch=b1&service=s9");
  });

  it("asks for live status the way the layout does (stale allowed)", async () => {
    loadLiveServices.mockResolvedValue(seedWith("b1"));
    await run().catch(() => {});
    expect(status).toHaveBeenCalledWith("samis", { allowStale: true });
  });
});

describe("/book stays the location step", () => {
  it("2 branches: no redirect", async () => {
    loadLiveServices.mockResolvedValue(seedWith("b1", "b2"));
    await expect(run()).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each([
    ["no seed (the server read failed part-way)", () => loadLiveServices.mockResolvedValue({ services: [], seed: null })],
    ["no live read at all", () => loadLiveServices.mockResolvedValue(null)],
    ["the live read throws", () => loadLiveServices.mockRejectedValue(new Error("x"))],
  ])("%s: no redirect (the browser moves on by itself, as before)", async (_n, arrange) => {
    arrange();
    await expect(run()).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  it.each(["not_live", "not_found", "error"])("studio %s: no redirect here (the layout sends it away)", async (s) => {
    status.mockResolvedValue({ status: s, phone: null });
    loadLiveServices.mockResolvedValue(seedWith("b1"));
    await expect(run()).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
    expect(loadLiveServices).not.toHaveBeenCalled();
  });

  it("engine off or no provider: no redirect, nothing read", async () => {
    active.mockReturnValue(false);
    await expect(run()).resolves.toBeTruthy();
    getProvider.mockResolvedValue(undefined);
    await expect(run()).resolves.toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
    expect(loadLiveServices).not.toHaveBeenCalled();
  });
});
