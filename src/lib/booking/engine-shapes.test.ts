import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchEngineBranchServices } from "./engine-data";
import { fetchLiveServices, resetLiveServicesCache } from "./engine-live-services";
import { SCENARIOS, restPath, type Scenario } from "./engine-live-services.fixtures";
import { servicesForBranch } from "./engine-shapes";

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
    expect(checked.filter((c) => c.endsWith("branches")).length).toBeGreaterThanOrEqual(8);
  });
});
