import { describe, expect, it } from "vitest";
import { sameAsLinks, studioBranches, studioWebsites } from "./studio-branches";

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
