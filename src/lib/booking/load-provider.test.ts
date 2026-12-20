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

describe("applyLive sets the one branch's Map link (ZMKT-141)", () => {
  const detail = (mapsUrl: string | null) => ({ branch: { id: "b", mapsUrl }, hours: null });
  const apply = (branchDetails: unknown, p = provider({ branchMapsUrl: "old" })) => {
    applyLive(p, { ...live(null), branchDetails } as unknown as LiveServices);
    return p.branchMapsUrl;
  };
  it("one branch with a Map link → that link", () => expect(apply([detail("https://share.google/x")])).toBe("https://share.google/x"));
  it("one branch with none → unset", () => expect(apply([detail(null)])).toBeUndefined());
  it("several branches → unset (the search stays)", () => expect(apply([detail("https://a.test"), detail("https://b.test")])).toBeUndefined());
  it("branches not read → unset", () => expect(apply(null)).toBeUndefined());
});

describe("applyLive sets the one branch's address (ZMKT-141)", () => {
  const detail = (address: string | null) => ({ branch: { id: "b", address, mapsUrl: null }, hours: null });
  const apply = (branchDetails: unknown) => {
    const p = provider({ address: "db address" });
    applyLive(p, { ...live(null), branchDetails } as unknown as LiveServices);
    return p.address;
  };
  it("one branch with an address → bookX's address", () => expect(apply([detail("Lazimpat, Kathmandu")])).toBe("Lazimpat, Kathmandu"));
  it("one branch with no address → keeps the stored one", () => expect(apply([detail(null)])).toBe("db address"));
  it("several branches → unchanged", () => expect(apply([detail("A"), detail("B")])).toBe("db address"));
  it("branches not read → unchanged", () => expect(apply(null)).toBe("db address"));
});
