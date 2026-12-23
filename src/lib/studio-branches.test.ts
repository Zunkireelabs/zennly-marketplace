import { describe, expect, it } from "vitest";
import { sameAsLinks, studioBranches, studioWebsites, placeFor } from "./studio-branches";
import { mapEmbedUrl } from "./directions";

describe("sameAsLinks", () => {
  it("puts the studio's own website first, then the extra profile", () => {
    expect(sameAsLinks("sami-s-brow-and-lashes", "https://maps.example/x")).toEqual(["https://www.sbal.com.np/", "https://maps.example/x"]);
  });
  it("returns nothing for a studio with no confirmed website", () => {
    expect(sameAsLinks("sample-studio")).toEqual([]);
  });
  it("every studio with branch pages has a website on file", () => {
    for (const slug of Object.keys(studioBranches)) expect(studioWebsites[slug]).toMatch(/^https:\/\//);
  });
});

it("placeFor: the chosen outlet, else only the city for a several-outlet studio", () => {
  const nuad = { slug: "nuad-thai-spa", location: "Lazimpat, Kathmandu", city: "Kathmandu" };
  expect(placeFor(nuad, studioBranches["nuad-thai-spa"][1])).toBe("Thamel, Kathmandu");
  expect(placeFor(nuad)).toBe("Kathmandu");
  expect(placeFor({ ...nuad, slug: "other" })).toBe("Lazimpat, Kathmandu");
});

it("mapEmbedUrl: a chosen outlet's pin beats the name search", () => {
  expect(mapEmbedUrl({ name: "Nuad", address: "Thamel", branchPin: "27.7,85.3" })).toContain("q=27.7%2C85.3&");
});
