import { describe, expect, it } from "vitest";
import { buildPhone, COUNTRIES, countryByCode, normalizePhone, splitPhone } from "./normalize";

const c = (code: string) => countryByCode(code)!;
const e164 = (code: string, input: string) => {
  const r = buildPhone(c(code), input);
  return r.ok ? r.e164 : r.reason;
};

describe("COUNTRIES", () => {
  it("has Nepal first, unique ISO codes, valid dial codes and flags", () => {
    expect(COUNTRIES[0].code).toBe("NP");
    expect(new Set(COUNTRIES.map((x) => x.code)).size).toBe(COUNTRIES.length);
    expect(COUNTRIES.length).toBeGreaterThan(230);
    for (const x of COUNTRIES) {
      expect(x.dial).toMatch(/^\+[1-9]\d{0,3}$/);
      expect(x.code).toMatch(/^[A-Z]{2}$/);
    }
    expect(c("NP").flag).toBe("🇳🇵");
    const rest = COUNTRIES.slice(1).map((x) => x.name);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, "en")));
  });
  it("has the countries our studios' customers already use", () => {
    expect(c("KW").dial).toBe("+965");
    expect(c("NL").dial).toBe("+31");
  });
});

describe("buildPhone: Nepal", () => {
  it("keeps a plain mobile", () => expect(e164("NP", "9812345678")).toBe("+9779812345678"));
  it("ignores spaces and dashes", () => expect(e164("NP", "98-1234 5678")).toBe("+9779812345678"));
  it("drops the 0 of 0 + mobile", () => expect(e164("NP", "09812345678")).toBe("+9779812345678"));
  it("keeps a landline's trunk 0, like the existing +9770… rows", () => {
    expect(e164("NP", "01-4412345")).toBe("+977014412345");
    expect(e164("NP", "014412345")).toBe("+977014412345");
  });
  it("keeps a landline without a 0", () => expect(e164("NP", "1 4412345")).toBe("+97714412345"));
  it("honours a pasted +977 number, keeping a landline 0", () => {
    expect(e164("NP", "+977 9812345678")).toBe("+9779812345678");
    expect(e164("NP", "+977 014412345")).toBe("+977014412345");
    expect(e164("IN", "+977 9812345678")).toBe("+9779812345678");
  });
  it("matches the number bookX holds: same digits as a bare number", () => {
    expect(e164("NP", "9812345678").replace(/\D/g, "")).toBe("9779812345678");
  });
});

describe("buildPhone: other countries", () => {
  it("India", () => expect(e164("IN", "98765 43210")).toBe("+919876543210"));
  it("pasted +91 under another country", () => expect(e164("NP", "+91 98765 43210")).toBe("+919876543210"));
  it("UK drops a single trunk 0", () => expect(e164("GB", "07911 123456")).toBe("+447911123456"));
  it("pasted +44 07… drops the trunk 0 too", () => expect(e164("NP", "+44 07911 123456")).toBe("+447911123456"));
  it("drops every leading trunk 0, so the saved number is stable", () => expect(e164("GB", "0079111234")).toBe("+4479111234"));
  it("Kuwait (+965, not in the old list)", () => expect(e164("KW", "5000 1234")).toBe("+96550001234"));
  it("Netherlands", () => expect(e164("NL", "06 12345678")).toBe("+31612345678"));
});

describe("buildPhone: shared dial codes", () => {
  it("+1 keeps the picked country for US and CA", () => {
    const us = buildPhone(c("US"), "(415) 555-2671");
    const ca = buildPhone(c("CA"), "(416) 555-2671");
    expect(us).toMatchObject({ ok: true, e164: "+14155552671", country: { code: "US" } });
    expect(ca).toMatchObject({ ok: true, e164: "+14165552671", country: { code: "CA" } });
  });
  it("a pasted +1 under CA stays CA, under Nepal is the US", () => {
    expect(buildPhone(c("CA"), "+1 416 555 2671")).toMatchObject({ ok: true, country: { code: "CA" } });
    expect(buildPhone(c("NP"), "+1 415 555 2671")).toMatchObject({ ok: true, country: { code: "US" } });
  });
  it("a pasted +44 is the UK, +7 Russia (unless Kazakhstan is picked)", () => {
    expect(buildPhone(c("NP"), "+44 7911 123456")).toMatchObject({ ok: true, country: { code: "GB" } });
    expect(buildPhone(c("NP"), "+7 912 345 6789")).toMatchObject({ ok: true, country: { code: "RU" } });
    expect(buildPhone(c("KZ"), "+7 701 234 5678")).toMatchObject({ ok: true, country: { code: "KZ" } });
  });
  it("a pasted Caribbean number finds its own country", () => {
    expect(buildPhone(c("US"), "+1 876 555 1234")).toMatchObject({ ok: true, country: { code: "JM" } });
  });
});

describe("buildPhone: rejects", () => {
  it("letters and extensions, not stripped", () => {
    expect(e164("NP", "9812345678 ext 4")).toBe("letters");
    expect(e164("NP", "9812345678 x12")).toBe("letters");
    expect(e164("IN", "98765 43210 ext. 4")).toBe("letters");
    expect(e164("NP", "98123#45")).toBe("letters");
    expect(e164("NP", "call me")).toBe("letters");
  });
  it("too long, too short, empty, stray +", () => {
    expect(e164("IN", "9876543210123456")).toBe("invalid");
    expect(e164("NP", "981234567890")).toBe("invalid");
    expect(e164("NP", "12345")).toBe("invalid");
    expect(e164("NP", "")).toBe("invalid");
    expect(e164("NP", "   ")).toBe("invalid");
    expect(e164("NP", "98123+45678")).toBe("invalid");
  });
  it("an unknown pasted code", () => expect(e164("NP", "+999 123456789")).toBe("invalid"));
  it("E.164 limit of 15 digits", () => {
    expect(e164("US", "123456789012345")).toBe("invalid"); // +1 and 15 digits = 16
    expect(e164("US", "12345678901234")).toBe("+112345678901234"); // exactly 15 digits in all
  });
});

describe("splitPhone", () => {
  it("splits by the saved country", () => {
    expect(splitPhone("+9779812345678", "NP")).toMatchObject({ country: { code: "NP" }, national: "9812345678" });
    expect(splitPhone("+14165552671", "CA")).toMatchObject({ country: { code: "CA" }, national: "4165552671" });
  });
  it("keeps a landline's 0 so it round-trips", () => {
    expect(splitPhone("+977014412345", "NP").national).toBe("014412345");
  });
  it("finds the country when none is saved", () => {
    expect(splitPhone("+96550001234", null)).toMatchObject({ country: { code: "KW" }, national: "50001234" });
  });
  it("ignores a saved country that does not match the number", () => {
    expect(splitPhone("+919876543210", "NP")).toMatchObject({ country: { code: "IN" }, national: "9876543210" });
  });
  it("no phone: the saved country, else Nepal", () => {
    expect(splitPhone(null, "IN")).toMatchObject({ country: { code: "IN" }, national: "" });
    expect(splitPhone(undefined, null)).toMatchObject({ country: { code: "NP" }, national: "" });
  });
  it("what splitPhone returns builds back to the same number", () => {
    for (const [p, k] of [["+9779812345678", "NP"], ["+447911123456", "GB"], ["+14155552671", "US"], ["+96550001234", "KW"], ["+977014412345", "NP"]] as const) {
      const s = splitPhone(p, k);
      expect(buildPhone(s.country, s.national)).toMatchObject({ ok: true, e164: p });
    }
  });
});

describe("normalizePhone (sign-in) still works with the full list", () => {
  it("Nepal mobile, other dial codes, unknown dial", () => {
    expect(normalizePhone("+977", "9812345678")).toBe("+9779812345678");
    expect(normalizePhone("+965", "50001234")).toBe("+96550001234");
    expect(normalizePhone("+1", "4155552671")).toBe("+14155552671");
    expect(normalizePhone("+999", "123456789")).toBeNull();
  });
});

describe("round trip: what is saved rebuilds to itself on the next booking", () => {
  const cases: [string, string][] = [
    ["NP", "9812345678"], ["NP", "09812345678"], ["NP", "01-4412345"], ["NP", "014412345"], ["NP", "1 4412345"],
    ["NP", "+977 9812345678"], ["NP", "+977 014412345"], ["IN", "98765 43210"], ["NP", "+91 98765 43210"],
    ["GB", "07911 123456"], ["NP", "+44 07911 123456"], ["GB", "0079111234"], ["GB", "000791112345"],
    ["KW", "5000 1234"], ["NL", "06 12345678"], ["US", "(415) 555-2671"], ["CA", "416 555 2671"],
    ["NP", "+1 415 555 2671"], ["US", "+1 876 555 1234"], ["KZ", "+7 701 234 5678"],
  ];
  it.each(cases)("%s %s", (code, input) => {
    const first = buildPhone(c(code), input);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const s = splitPhone(first.e164, first.country.code);
    const second = buildPhone(s.country, s.national);
    expect(second).toMatchObject({ ok: true, e164: first.e164 });
    if (second.ok) expect(second.country.code).toBe(first.country.code);
  });
});
