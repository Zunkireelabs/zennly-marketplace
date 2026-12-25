import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/collections", () => ({ getCollectionSlugs: async () => [] }));
vi.mock("@/lib/providers-data", () => ({ getProviders: async () => [] }));
vi.mock("@/lib/areas-data", () => ({ getProvidersWithLiveServices: async () => [] }));

import sitemap from "./sitemap";

describe("sitemap", () => {
  it("leaves out /refer while there is no referral offer (ZMKT-167)", async () => {
    const paths = (await sitemap()).map((e) => new URL(e.url).pathname);
    expect(paths).toContain("/terms");
    expect(paths).not.toContain("/refer");
  });
});
