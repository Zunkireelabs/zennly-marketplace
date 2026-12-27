import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let ui: Record<string, unknown> = {};
vi.mock("@/components/provider/provider-shell", () => ({ useProviderUi: () => ui }));

import { BookingCard, MobileBookBar } from "@/components/provider/booking-card";
import { ServicesSection } from "@/components/provider/services-section";
import type { Provider } from "@/lib/providers";
import { fetchLiveServices, refreshLiveServices, resetLiveServicesCache } from "./engine-live-services";
import { SCENARIOS, restPath, scenarioFetch } from "./engine-live-services.fixtures";
import { applyLive } from "./load-provider";

const RPC = "rpc/public_get_bookable_services";
const FULL = SCENARIOS["scope on: full studio"].replies;
const SCOPED = { scopeToBranches: true };
const reads = (replies: Record<string, unknown>) => {
  const mock = vi.fn(scenarioFetch(replies));
  vi.stubGlobal("fetch", mock);
  return mock;
};

beforeEach(() => {
  resetLiveServicesCache();
  vi.useFakeTimers();
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.example.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("an empty bookX list is an answer: no services (ZMKT-185)", () => {
  it("none, no from price, branches still known, and no links asked for with an empty id list", async () => {
    const mock = reads({ ...FULL, [RPC]: [] });
    const live = await fetchLiveServices("spa", SCOPED);
    expect(live).toMatchObject({ services: [], serviceCategories: [], fromPrice: 0, seed: { services: [], links: [] } });
    expect(live!.branchDetails).toHaveLength(2);
    expect(mock.mock.calls.map((c) => restPath(String(c[0])))).not.toContain("branch_service_links");
  });

  it("replaces the older copy in memory, and the warm-up counts it as read", async () => {
    reads(FULL);
    expect((await fetchLiveServices("spa", SCOPED))!.services.length).toBeGreaterThan(0);
    const mock = reads({ ...FULL, [RPC]: [] });
    expect(await refreshLiveServices("spa", SCOPED)).not.toBeNull();
    const asked = mock.mock.calls.length;
    expect((await fetchLiveServices("spa", SCOPED))!.services).toEqual([]);
    expect(mock.mock.calls.length).toBe(asked); // from memory
  });

  it("applied to a studio, it clears the stored services and price", async () => {
    reads({ ...FULL, [RPC]: [] });
    const p = { services: [{ id: "old" }], serviceCategories: ["Old"], fromPrice: 900 } as unknown as Provider;
    applyLive(p, await fetchLiveServices("spa", SCOPED));
    expect(p).toMatchObject({ services: [], serviceCategories: [], fromPrice: 0 });
  });
});

describe("a real failure is not an empty list", () => {
  it.each([
    ["an error", () => scenarioFetch({ ...FULL, [RPC]: null })],
    ["not a list", () => scenarioFetch({ ...FULL, [RPC]: { error: "x" } })],
    ["no answer", () => () => new Promise<Response>(() => {})],
  ])("%s: null, and the good copy in memory stays", async (_name, failing) => {
    reads(FULL);
    const good = await fetchLiveServices("spa", SCOPED);
    vi.stubGlobal("fetch", vi.fn(failing()));
    const failed = refreshLiveServices("spa", SCOPED);
    await vi.advanceTimersByTimeAsync(2500);
    expect(await failed).toBeNull();
    expect(await fetchLiveServices("spa", SCOPED)).toEqual(good);
  });
});

describe("services exist but no branch offers one", () => {
  const nowhere = SCENARIOS["scope on: narrowing empties the list (none shown)"].replies;
  it("branches and links both read: none shown", async () => {
    reads(nowhere);
    expect(await fetchLiveServices("spa", SCOPED)).toMatchObject({ services: [], serviceCategories: [], fromPrice: 0 });
  });
  it.each(["branch_service_links", "branches"])("%s not read: the studio's whole list, as before", async (path) => {
    reads({ ...nowhere, [path]: null });
    expect((await fetchLiveServices("spa", SCOPED))!.services).toHaveLength(6);
  });
});

describe("the studio page with nothing to book", () => {
  it("says so in the list, the card and the phone bar: no Book button, no price", () => {
    ui = {
      provider: { slug: "s", name: "S", modality: "Spa", location: "Patan", engineProviderId: "spa", services: [], serviceCategories: [], fromPrice: 0 },
      availability: { state: "no_services" },
      selectedServices: [],
    };
    for (const el of [<ServicesSection key="s" />, <BookingCard key="c" />, <MobileBookBar key="b" />]) {
      const html = renderToStaticMarkup(el);
      expect(html).toContain("No services can be booked online right now.");
      expect(html).not.toMatch(/<button|Rs|Starting from|All services/);
    }
  });
});
