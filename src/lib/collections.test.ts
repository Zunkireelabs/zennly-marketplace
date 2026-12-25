import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./prisma", () => ({ prisma: null }));
vi.mock("./collections-seed", () => ({
  collectionSeeds: [
    { slug: "empty", label: "Empty", providers: ["gone"] },
    { slug: "open", label: "Open", providers: ["gone", "nuad"] },
  ],
}));
vi.mock("./providers-data", () => ({ getProviders: vi.fn(async () => [{ slug: "nuad" }]) }));

import { getCollection, getCollectionSlugs, getCollectionTiles } from "./collections";

describe("a collection with no live studio does not exist", () => {
  it("is left out of tiles and slugs, and not found", async () => {
    expect((await getCollectionTiles()).map((c) => c.slug)).toEqual(["open"]);
    expect(await getCollectionSlugs()).toEqual(["open"]);
    expect(await getCollection("empty")).toBeUndefined();
  });
  it("one with a live studio is found, with only the live studios", async () => {
    expect((await getCollection("open"))?.providers.map((p) => p.slug)).toEqual(["nuad"]);
  });
});
