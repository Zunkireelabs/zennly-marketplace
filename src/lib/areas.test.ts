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

describe("brow services", () => {
  it("land on exactly one of threading, brows or microblading", () => {
    const kinds = ["threading", "brows", "microblading"].map((k) => getServiceKind(k)!);
    const hit = (name: string) => kinds.filter((k) => k.match.test(name)).map((k) => k.slug);
    expect(hit("Threading - Eyebrows")).toEqual(["threading"]);
    expect(hit("Brow Lamination")).toEqual(["brows"]);
    expect(hit("HD Brows")).toEqual(["brows"]);
    expect(hit("Nano Brows")).toEqual(["microblading"]);
    expect(hit("Cosmetic Brow Touch Ups 6 month")).toEqual(["microblading"]);
  });
});

describe("priceSpread", () => {
  it("ignores the odd cheapest and dearest items when there are six or more prices", async () => {
    const { priceSpread } = await import("./areas");
    expect(priceSpread([200, 1500, 1800, 2500, 4000, 11000])).toBe("most NPR 1,500 to NPR 4,000");
    expect(priceSpread([150, 300, 400, 500, 600, 700, 800, 34999])).toBe("most NPR 300 to NPR 800");
    expect(priceSpread([150, 400, 700, 34999])).toBe("NPR 150 to NPR 34,999");
    expect(priceSpread([1900])).toBe("NPR 1,900");
    expect(priceSpread([2000, 3000])).toBe("NPR 2,000 to NPR 3,000");
  });
});
