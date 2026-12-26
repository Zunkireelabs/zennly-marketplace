import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchEngineBranchServices } from "./engine-data";
import { fetchLiveServices, resetLiveServicesCache } from "./engine-live-services";
import { SCENARIOS, restPath, scenarioFetch, type Scenario } from "./engine-live-services.fixtures";
import { ORG_SELECT, seedFor, servicesForBranch, toEngineOrg } from "./engine-shapes";

/**
 * ZMKT-55: the booking pages may start from the server's seed instead of reading bookX from the
 * browser. That is only safe if, for every branch, the seed gives exactly what the browser read
 * would have given. Both go through branchServices(); this checks the whole path, over every
 * ZMKT-41 fixture scenario, with the browser read answered like PostgREST answers supabase-js.
 */

/** PostgREST as supabase-js sees it: `.single()` reads get one object; `in.(…)` filters apply. */
function browserFetch(replies: Scenario) {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = new URL(String(input));
    const path = restPath(url.toString());
    const body = replies[path];
    if (body === null || body === undefined) return new Response("{}", { status: 500 });
    if (path === "branches" && url.searchParams.has("id")) {
      const id = url.searchParams.get("id")!.replace(/^eq\./, "");
      const row = (body as { id: string }[]).find((b) => b.id === id);
      return row ? new Response(JSON.stringify(row), { status: 200 }) : new Response("{}", { status: 406 });
    }
    if (path === "branch_service_links") {
      const ids = (url.searchParams.get("service_id") ?? "").replace(/^in\.\(|\)$/g, "").split(",");
      return new Response(JSON.stringify((body as { service_id: string }[]).filter((l) => ids.includes(l.service_id))), { status: 200 });
    }
    return new Response(JSON.stringify(body), { status: 200 });
  };
}

beforeEach(() => {
  resetLiveServicesCache();
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.example.test");
  vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const withSeed = Object.entries(SCENARIOS).filter(([, s]) => s.scope);
const checked: string[] = [];

describe("seeded services = the browser's own read, branch by branch (ZMKT-55)", () => {
  it.each(withSeed)("%s", async (_name, { replies }) => {
    vi.stubGlobal("fetch", vi.fn(browserFetch(replies)));
    const live = await fetchLiveServices("fixture-spa", { scopeToBranches: true });
    const seed = live?.seed ?? null;
    if (!seed) {
      checked.push(`${_name}: no seed`);
      return; // nothing to seed from: the pages read from the browser, as before
    }
    checked.push(`${_name}: ${seed.branches.length} branches`);
    expect(seed.branches.length).toBeGreaterThan(0);
    for (const b of seed.branches) {
      const fromBrowser = await fetchEngineBranchServices("fixture-spa", b.id);
      expect(servicesForBranch(seed, b.id)).toEqual(fromBrowser);
    }
  });

  it("covers branches that narrow differently (so the check isn't vacuous)", async () => {
    vi.stubGlobal("fetch", vi.fn(browserFetch(SCENARIOS["scope on: full studio"]!.replies)));
    const seed = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!.seed!;
    const [annex, main] = seed.branches;
    const a = servicesForBranch(seed, annex!.id).map((s) => s.name);
    const m = servicesForBranch(seed, main!.id).map((s) => s.name);
    expect(a).toContain("Annex-only Facial");
    expect(m).not.toContain("Annex-only Facial");
    expect(m).not.toContain("Hair Spa"); // Main excludes Hair
    expect(a).not.toContain("Old Branch Wrap"); // linked only to an inactive branch
  });
});

describe("the scenarios above really compared something", () => {
  it("most scope-on scenarios produce a seed", () => {
    // 7: every scope-on scenario whose reads all succeeded (links failing gives no seed, by design).
    expect(checked.filter((c) => c.endsWith("branches")).length).toBeGreaterThanOrEqual(7);
  });
});

describe("no seed without the links read (ZMKT-55 review)", () => {
  it("links read failed → seed null (the browser reads instead); the page's own fields still come back", async () => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(SCENARIOS["scope on: links read fails"]!.replies)));
    const live = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!;
    expect(live.seed).toBeNull();
    expect(live.services.length).toBeGreaterThan(0); // the 4 original fields: see the parity snapshot
  });

  it("no links at all ([]) is a real answer: seeded, links []", async () => {
    vi.stubGlobal("fetch", vi.fn(scenarioFetch(SCENARIOS["scope on: no links at all"]!.replies)));
    const live = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!;
    expect(live.seed).not.toBeNull();
    expect(live.seed!.links).toEqual([]);
  });
});

describe("a seed that doesn't know the URL's branch is dropped (ZMKT-55 review)", () => {
  const seed = { org: {}, branches: [{ id: "A" }, { id: "C" }], excludedByBranch: {}, services: [], links: [] } as unknown as Parameters<typeof seedFor>[0];
  it("branch in the seed, or no branch: the seed is used", () => {
    expect(seedFor(seed, "A")).toBe(seed);
    expect(seedFor(seed, undefined)).toBe(seed);
    expect(seedFor(null, "A")).toBeNull();
  });
  it("branch B, seed [A, C]: no seed (read fresh from the browser)", () => {
    expect(seedFor(seed, "B")).toBeNull();
  });
});

describe("only the two staff switches leave bookX's settings (ZMKT-188)", () => {
  const extra = { billing_legal_name: "Secret Ltd", paymentMethods: ["cash"] };

  it("asks bookX for the two switches, not the settings object", () => {
    expect(ORG_SELECT.split(",").filter((c) => c.includes("settings"))).toEqual([
      "show_staff_selection:settings->show_staff_selection",
      "enable_staff_ratings:settings->enable_staff_ratings",
    ]);
  });

  it("drops any other key a row carries, from the org and from the seed", async () => {
    const full = SCENARIOS["scope on: full studio"]!;
    const [org] = full.replies.organizations as Record<string, unknown>[];
    const row = { ...org, ...extra, settings: extra };
    vi.stubGlobal("fetch", scenarioFetch({ ...full.replies, organizations: [row] }));
    const { seed } = (await fetchLiveServices("fixture-spa", { scopeToBranches: true }))!;
    for (const mapped of [toEngineOrg(row), seed!.org]) {
      expect(JSON.stringify(mapped)).not.toMatch(/settings|billing|paymentMethods|Secret/);
    }
  });

  it.each([
    [true, true],
    [false, false],
    [null, false],
    [undefined, false],
  ])("a switch bookX sends as %s is %s", (sent, expected) => {
    expect(toEngineOrg({ show_staff_selection: sent }).showStaffSelection).toBe(expected);
    expect(toEngineOrg({ enable_staff_ratings: sent }).enableStaffRatings).toBe(expected);
  });
});
