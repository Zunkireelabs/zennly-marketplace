import { describe, expect, it } from "vitest";
import { branchDirectionsUrl, directionsUrl, mapEmbedUrl, placeQuery } from "./directions";

const sami = { name: "Sami's Brow and Lashes", address: "Lazimpat Rd, Kathmandu, Bagmati Province 44600" };

describe("studio map links", () => {
  it("searches by name, then address", () => {
    expect(placeQuery(sami)).toBe("Sami's Brow and Lashes, Lazimpat Rd, Kathmandu, Bagmati Province 44600");
  });

  it("builds the Get directions link as a Google Maps api=1 search", () => {
    expect(directionsUrl(sami)).toBe(
      "https://www.google.com/maps/search/?api=1&query=Sami's%20Brow%20and%20Lashes%2C%20Lazimpat%20Rd%2C%20Kathmandu%2C%20Bagmati%20Province%2044600"
    );
  });

  it("builds the keyless English embed from the same query", () => {
    const url = new URL(mapEmbedUrl(sami));
    expect(url.origin + url.pathname).toBe("https://www.google.com/maps");
    expect(url.searchParams.get("output")).toBe("embed");
    expect(url.searchParams.get("hl")).toBe("en");
    expect(url.searchParams.get("q")).toBe(placeQuery(sami));
    expect(new URL(directionsUrl(sami)).searchParams.get("query")).toBe(placeQuery(sami));
  });

  it("encodes characters that would break the URL", () => {
    const tricky = { name: "Salt & Stone #2", address: "50% Off St?, Kathmandu=1" };
    const embed = mapEmbedUrl(tricky);
    expect(embed).toContain("q=Salt%20%26%20Stone%20%232%2C%2050%25%20Off%20St%3F%2C%20Kathmandu%3D1&");
    expect(new URL(embed).searchParams.get("q")).toBe("Salt & Stone #2, 50% Off St?, Kathmandu=1");
    expect(new URL(directionsUrl(tricky)).searchParams.get("query")).toBe("Salt & Stone #2, 50% Off St?, Kathmandu=1");
  });
});

describe("branchDirectionsUrl (ZMKT-141)", () => {
  const search = directionsUrl(sami);
  const go = (mapsUrl?: string | null) => branchDirectionsUrl(sami.name, sami.address, mapsUrl);

  it("uses the branch's Map link when it is https or http", () => {
    expect(go("https://share.google/XMxeeHsqq5K2tQAOP")).toBe("https://share.google/XMxeeHsqq5K2tQAOP");
    expect(go(" http://maps.example/x ")).toBe("http://maps.example/x");
  });

  it("falls back to the name + address search for anything else", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "ftp://x.test/a", "not a url", "", "   ", null, undefined]) {
      expect(go(bad)).toBe(search);
    }
  });
});
