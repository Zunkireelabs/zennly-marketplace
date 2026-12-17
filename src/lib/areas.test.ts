import { describe, expect, it } from "vitest";
import type { Provider } from "./providers";
import { realProviders } from "./providers-real";
import { areaPages, branchesIn, getArea, getServiceKind, servicesOfKind, studiosIn } from "./areas";

const providers = realProviders as Provider[];

describe("areas", () => {
  it("finds Nuad in each of its neighbourhoods and both cities, but not Sami's in Thamel", () => {
    for (const slug of ["kathmandu", "lalitpur", "lazimpat", "thamel", "sanepa", "bhaisepati"]) {
      expect(studiosIn(getArea(slug)!, providers).map((p) => p.slug), slug).toContain("nuad-thai-spa");
    }
    expect(studiosIn(getArea("thamel")!, providers).map((p) => p.slug)).not.toContain("sami-s-brow-and-lashes");
  });

  it("lists the outlets in an area for linking", () => {
    expect(branchesIn(getArea("lalitpur")!, providers).map((b) => b.branch.slug).sort()).toEqual(["bhaisepati", "sanepa"]);
  });

  it("only makes a service page when a studio there lists that service, cheapest first", () => {
    const lashes = getServiceKind("lashes")!;
    expect(servicesOfKind(lashes, studiosIn(getArea("thamel")!, providers))).toHaveLength(0);
    const prices = servicesOfKind(lashes, studiosIn(getArea("lazimpat")!, providers)).map((s) => s.price);
    expect(prices.length).toBeGreaterThan(0);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(areaPages(providers).some((p) => p.area.slug === "thamel" && p.kind?.slug === "lashes")).toBe(false);
  });
});

describe("branch coordinates", () => {
  it("are inside Nepal, latitude first, and set together", async () => {
    const { studioBranches } = await import("./studio-branches");
    for (const b of Object.values(studioBranches).flat()) {
      expect(b.lat === undefined, b.slug).toBe(b.lng === undefined);
      if (b.lat !== undefined && b.lng !== undefined) {
        expect(b.lat, b.slug).toBeGreaterThan(26);
        expect(b.lat, b.slug).toBeLessThan(31);
        expect(b.lng, b.slug).toBeGreaterThan(80);
        expect(b.lng, b.slug).toBeLessThan(89);
      }
    }
  });
});
