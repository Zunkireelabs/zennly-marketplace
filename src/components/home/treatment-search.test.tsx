import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/currency/use-currency", () => ({ useCurrency: () => ({ format: String }) }));

import type { SearchIndex } from "@/lib/home-rails";
import { Highlight, useSearchResults } from "./treatment-search";

const studio = (slug: string, name: string) => ({
  slug, name, city: "Kathmandu", region: "Nepal", areas: ["Thamel"], address: "Thamel", modalities: ["Spa"], rating: 4, reviewCount: 1, isNew: false, image: "",
});
const index = {
  studios: [studio("lotus", "Café Lotus"), studio("np", "मसाज घर")],
  treatments: [{ name: "Thai Massage", fromPrice: 1, studios: ["lotus"] }],
} as unknown as SearchIndex;

function search(query: string) {
  let results!: ReturnType<typeof useSearchResults>;
  function Probe() {
    results = useSearchResults(index, query, "all", null);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return { treatments: results.treatments.map((i) => i.label), studios: results.studios.map((i) => i.label) };
}

describe("useSearchResults (ZMKT-195)", () => {
  it("a Nepali word is typed text, not an empty box", () => {
    expect(search("योग")).toEqual({ treatments: [], studios: [] });
    expect(search("मसाज")).toEqual({ treatments: [], studios: ["मसाज घर"] });
  });

  it("an empty box still lists everything, and Latin accents don't matter", () => {
    expect(search("  ").studios).toHaveLength(2);
    expect(search("cafe").studios).toEqual(["Café Lotus"]);
    expect(search("café").studios).toEqual(["Café Lotus"]);
  });
});

describe("Highlight (ZMKT-195)", () => {
  const bold = (text: string, query: string) => renderToStaticMarkup(<Highlight text={text} query={query} />).replace(/ class="[^"]*"/, "");

  it("doesn't throw when lower-casing changes the text's length", () => {
    for (const query of ["spa", "a", "i"]) expect(() => bold("İİİ Spa", query)).not.toThrow();
  });

  it("never cuts a vowel sign off its letter", () => {
    expect(bold("मसाज घर", "मस")).toBe("<strong>मसा</strong>ज घर");
    expect(bold("Thai Massage", "mass")).toBe("Thai <strong>Mass</strong>age");
  });
});
