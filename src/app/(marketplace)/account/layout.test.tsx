import { describe, expect, it, vi } from "vitest";

// ZMKT-120: the account layout must read the studios at request time. The Docker image is built with no
// DATABASE_URL, so a prerendered layout carries no connected studios and Appointments says "No visits yet".
const calls: string[] = [];
vi.mock("next/server", () => ({ connection: async () => void calls.push("connection") }));
vi.mock("@/lib/providers-data", () => ({
  getProviders: async () => {
    calls.push("getProviders");
    return [
      { slug: "a", name: "A", city: "Kathmandu", image: "/a.jpg", engineProviderId: "org-a" },
      { slug: "b", name: "B", city: "Pokhara", image: "/b.jpg" },
    ];
  },
}));
vi.mock("@/components/layout/site-nav", () => ({ SiteNav: () => null }));
vi.mock("@/components/layout/footer", () => ({ Footer: () => null }));
vi.mock("@/components/account/account-data-provider", () => ({ AccountDataProvider: () => null }));
vi.mock("@/components/account/account-shell", () => ({ AccountShell: () => null }));

import AccountLayout, * as layoutModule from "./layout";

describe("account layout", () => {
  it("waits for a real request before reading the providers", async () => {
    calls.length = 0;
    await AccountLayout({ children: null });
    expect(calls).toEqual(["connection", "getProviders"]);
  });

  it("does not opt back into a cached render", () => {
    expect("revalidate" in layoutModule).toBe(false);
  });
});
