import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => search,
  usePathname: () => "/providers/fixture-studio/book",
}));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: null, openLogin: vi.fn() }) }));
vi.mock("@/lib/booking/engine-flag", () => ({ isEngineActive: (id: unknown) => Boolean(id), engineBookingEnabled: () => true }));

import { BookFlow } from "./flow";
import { LocationStep } from "./location-step";
import { ServicesStep } from "./services-step";
import { fetchLiveServices, resetLiveServicesCache, type LiveServices } from "@/lib/booking/engine-live-services";
import { SCENARIOS, scenarioFetch } from "@/lib/booking/engine-live-services.fixtures";
import { servicesForBranch, type EngineSeed } from "@/lib/booking/engine-shapes";
import type { Provider } from "@/lib/providers";

/**
 * ZMKT-55: what a booking page renders FIRST (the server HTML the browser hydrates), with and
 * without the server's seed. With it, the step has its list at once: no "Loading…", no wait on
 * bookX. Without it, exactly today's first render. Effects (the browser reads) don't run here.
 */
const ANNEX = "b0000000-0000-4000-8000-00000000000b";
const MAIN = "b0000000-0000-4000-8000-00000000000a";

let live: LiveServices;
beforeEach(async () => {
  resetLiveServicesCache();
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.example.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
  vi.stubGlobal("fetch", vi.fn(scenarioFetch(SCENARIOS["scope on: full studio"]!.replies)));
  live = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!;
  // The page's own first render must not ask bookX for anything.
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("no bookX call expected during render"))));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const provider = (): Provider =>
  ({
    slug: "fixture-studio",
    name: "Fixture Studio",
    engineProviderId: "fixture-spa",
    services: live.services,
    serviceCategories: live.serviceCategories,
    fromPrice: live.fromPrice,
  }) as unknown as Provider;

const render = (step: React.ReactNode, seed: EngineSeed | null, query: string) => {
  search = new URLSearchParams(query);
  return renderToStaticMarkup(
    <BookFlow provider={provider()} seed={seed}>
      {step}
    </BookFlow>
  );
};

describe("services step, first render (ZMKT-55)", () => {
  it("seeded: the branch's services are there at once, no 'Loading services'", () => {
    const html = render(<ServicesStep />, live.seed, `branch=${MAIN}`);
    expect(html).not.toContain("Loading services");
    const expected = servicesForBranch(live.seed!, MAIN).filter((s) => live.services.some((p) => p.id === s.id));
    expect(expected.length).toBeGreaterThan(0);
    for (const s of expected) expect(html).toContain(s.name);
    expect(html).not.toContain("Annex-only Facial"); // another branch's service
  });

  it("seeded, other branch: that branch's own list (as far as the studio's public list goes)", () => {
    const html = render(<ServicesStep />, live.seed, `branch=${ANNEX}`);
    expect(html).not.toContain("Loading services");
    const expected = servicesForBranch(live.seed!, ANNEX).filter((s) => live.services.some((p) => p.id === s.id));
    expect(expected.length).toBeGreaterThan(0);
    for (const s of expected) expect(html).toContain(s.name);
    // (Branch-by-branch differences are checked in engine-shapes.test.ts.)
  });

  it("no seed: today's first render, 'Loading services…'", () => {
    expect(render(<ServicesStep />, null, `branch=${MAIN}`)).toContain("Loading services");
  });
});

describe("location step, first render, a 2-branch studio (ZMKT-55)", () => {
  it("seeded: both locations listed at once, no 'Loading locations'", () => {
    const html = render(<LocationStep />, live.seed, "");
    expect(html).not.toContain("Loading locations");
    expect(html).toContain("Annex");
    expect(html).toContain("Main");
  });

  it("seeded (ZMKT-59): which locations can't take bookings is known at once, from the server's read", () => {
    const html = render(<LocationStep />, live.seed, "");
    // Annex has no rooms in this fixture: disabled from the first render, no browser read needed.
    expect(html.match(/Not taking online bookings right now/g)?.length).toBe(1);
    expect(html.match(/<button[^>]*disabled=""/g)?.length).toBe(1);
  });

  it("seeded without branch info (hours or rooms unread): nothing disabled until the browser has read them", () => {
    const html = render(<LocationStep />, { ...live.seed!, branchInfo: null }, "");
    expect(html).toContain("Annex");
    expect(html).not.toContain("Not taking online bookings right now");
  });

  it("no seed: today's first render, 'Loading locations…'", () => {
    expect(render(<LocationStep />, null, "")).toContain("Loading locations");
  });
});

describe("an out-of-date seed is not used (ZMKT-55 review)", () => {
  it("URL branch B, seed [Annex, Main]: today's fetch path (Loading services), not the seed", () => {
    const html = render(<ServicesStep />, live.seed, "branch=b-unknown");
    expect(html).toContain("Loading services");
  });
});

describe("a one-branch Book link after the studio adds a second location (ZMKT-58)", () => {
  it("the link's branch is still active: its Services, with 'Change location' to the location step", () => {
    const html = render(<ServicesStep />, live.seed, `branch=${MAIN}`);
    expect(html).not.toContain("Loading services");
    expect(html).toContain("Change location");
    expect(html).toContain('href="/providers/fixture-studio/book"');
  });
});

describe("a studio with nothing to book online (ZMKT-185)", () => {
  it("the services step says so at once, with no old service", async () => {
    resetLiveServicesCache();
    vi.stubGlobal("fetch", vi.fn(scenarioFetch({ ...SCENARIOS["scope on: full studio"]!.replies, "rpc/public_get_bookable_services": [] })));
    live = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!;
    const html = render(<ServicesStep />, live.seed, `branch=${MAIN}`);
    expect(html).toContain("No services can be booked online at this location right now.");
    expect(html).not.toMatch(/Rs|Continue|Pick one/);
    expect(html).not.toContain("Loading services");
  });
});
