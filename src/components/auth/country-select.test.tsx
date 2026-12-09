import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { COMMON_COUNTRIES, COUNTRIES, searchCountries } from "@/lib/auth/countries";
import { CountrySelect } from "./country-select";

const names = (q: string) => searchCountries(q).map((c) => c.code);

describe("searchCountries", () => {
  it("empty text lists everyone", () => expect(searchCountries("  ")).toHaveLength(COUNTRIES.length));
  it('"ku" finds Kuwait first', () => expect(names("ku")[0]).toBe("KW"));
  it("matches the ISO code", () => expect(names("kw")[0]).toBe("KW"));
  it('"44" finds every +44 country and nothing else', () => {
    const hit = searchCountries("44");
    expect(hit.map((c) => c.code).sort()).toEqual(["GB", "GG", "IM", "JE"]);
  });
  it('"+977" and "977" find Nepal', () => {
    expect(names("+977")).toEqual(["NP"]);
    expect(names("977")).toEqual(["NP"]);
  });
  it("is case-insensitive and finds the middle of a name", () => expect(names("KINGDOM")).toEqual(["GB"]));
  it("no match is empty", () => expect(searchCountries("zzzz")).toEqual([]));
});

describe("common countries", () => {
  it("are the studios' main markets, in order", () => {
    expect(COMMON_COUNTRIES.map((c) => c.code)).toEqual(["NP", "IN", "AU", "US", "GB", "AE", "QA", "MY", "KW"]);
  });
});

describe("CountrySelect (closed)", () => {
  const html = renderToStaticMarkup(<CountrySelect value="KW" onChange={() => {}} fieldClass="f" />);
  it("is a button showing the flag and dial code, collapsed", () => {
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("🇰🇼");
    expect(html).toContain("+965");
  });
  it("renders no list until opened", () => expect(html).not.toContain('role="listbox"'));
  it("falls back to Nepal for an unknown code", () => {
    expect(renderToStaticMarkup(<CountrySelect value="??" onChange={() => {}} fieldClass="f" />)).toContain("+977");
  });
});
