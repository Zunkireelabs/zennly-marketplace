import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/components/account/reschedule/reschedule-flow", () => ({ RescheduleFlow: () => null }));
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: (id: string | null) => Boolean(id) }));
const loadLiveServices = vi.fn();
vi.mock("@/lib/booking/load-provider", () => ({ loadLiveServices: (...a: unknown[]) => loadLiveServices(...a), applyLive: () => {} }));
const getProvider = vi.fn();
vi.mock("@/lib/providers-data", () => ({ getProvider: (...a: unknown[]) => getProvider(...a) }));

import Page from "./page";

const run = (studio = "nuad") =>
  Page({ params: Promise.resolve({ bookingNumber: "ZB-1" }), searchParams: Promise.resolve({ studio }) } as unknown as Parameters<typeof Page>[0]);

beforeEach(() => {
  getProvider.mockReset().mockResolvedValue({ slug: "nuad", engineProviderId: "nuad-org" });
  loadLiveServices.mockReset().mockResolvedValue({ seed: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("reschedule page switch (ZMKT-125)", () => {
  it("off (unset, empty or anything but 'on'): 404, and nothing is read for it", async () => {
    for (const v of [undefined, "", "off", "true"]) {
      vi.stubEnv("RESCHEDULE_ENABLED", v as string);
      await expect(run()).rejects.toThrow("NOT_FOUND");
    }
    expect(getProvider).not.toHaveBeenCalled();
    expect(loadLiveServices).not.toHaveBeenCalled();
  });

  it("on: the page renders the flow for the studio and booking number", async () => {
    vi.stubEnv("RESCHEDULE_ENABLED", "on");
    const el = (await run()) as { props: Record<string, unknown> };
    expect(el.props).toMatchObject({ slug: "nuad", bookingNumber: "ZB-1" });
    expect(el.props.provider).toMatchObject({ slug: "nuad" });
  });

  it("on, but no studio in the link: the flow gets no provider (its calm state)", async () => {
    vi.stubEnv("RESCHEDULE_ENABLED", "on");
    getProvider.mockResolvedValue(undefined);
    const el = (await run("nobody")) as { props: Record<string, unknown> };
    expect(el.props.provider).toBeNull();
  });
});
