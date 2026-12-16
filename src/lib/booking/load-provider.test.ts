import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { applyLive } from "./load-provider";
import type { LiveServices } from "./engine-live-services";
import type { EngineSeed } from "./engine-shapes";
import type { Provider } from "@/lib/providers";

const branch = (id: string) => ({ id, name: id }) as unknown as EngineSeed["branches"][number];
const live = (seed: Pick<EngineSeed, "branches"> | null): LiveServices =>
  ({ services: [], serviceCategories: [], fromPrice: 0, branchHours: null, seed }) as unknown as LiveServices;
const provider = (over: Partial<Provider> = {}) => ({ slug: "s", engineProviderId: "org", ...over }) as Provider;

describe("applyLive sets the Book branch (ZMKT-58)", () => {
  it("exactly one active branch → bookBranchId is that branch", () => {
    const p = provider();
    applyLive(p, live({ branches: [branch("only")] }));
    expect(p.bookBranchId).toBe("only");
  });

  it("two branches → unset (Book opens Location)", () => {
    const p = provider({ bookBranchId: "old" });
    applyLive(p, live({ branches: [branch("a"), branch("b")] }));
    expect(p.bookBranchId).toBeUndefined();
  });

  it("no seed (part of the read failed) → unset", () => {
    const p = provider({ bookBranchId: "old" });
    applyLive(p, live(null));
    expect(p.bookBranchId).toBeUndefined();
  });

  it("a failed read (null) changes nothing", () => {
    const p = provider();
    applyLive(p, null);
    expect(p.bookBranchId).toBeUndefined();
  });
});

describe("applyLive copies the cancel setting (ZMKT-112)", () => {
  it.each([[12, 12], [0, 0], [null, undefined]])("%s → %s", (read, expected) => {
    const p = {} as Parameters<typeof applyLive>[0];
    applyLive(p, { ...live(null), cancelCutoffHours: read });
    expect(p.cancelCutoffHours).toBe(expected);
  });
});
