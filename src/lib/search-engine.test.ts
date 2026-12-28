import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("./providers-data", () => ({ getProviders: async () => [] }));

import { matches as todayMatches } from "./search";
import { understand, type EngineService, type EngineStudio } from "./search-engine";
import names from "./search-engine.names.json";
import searches from "./search-engine.searches.json";

type Case = (typeof searches)[number] & { service?: string; studio?: string; mustNotInclude?: string };

// The two studios as the 27 Dec measurement built them (zennly-app docs/search-test/score.py).
const SAMI = ["Add-On Threading", "Brows", "Cosmetic Brow Tattoo (SPMU)", "Cosmetic Brow Touch Ups", "Lash Extensions - Full Set",
  "Lash Lift / Tint", "Lip Blush", "Mani & Pedi", "Nail Refills", "Nails", "Value Pack (Brows & Lashes)"];
const list = (o: Record<string, string>): EngineService[] => Object.entries(o).map(([name, category]) => ({ name, category }));
const nuad = list(names["nuad-thai-spa"]);
const sami = list(names["sami-s-brow-and-lashes"]);
const nuadServices = nuad.filter((s) => !SAMI.includes(s.category) && !/voucher/i.test(`${s.name}${s.category}`));
const samiServices = [...new Map([...nuad, ...sami].filter((s) => SAMI.includes(s.category.trim())).map((s) => [s.name, s])).values()];

// Branch places are made up for the test: the saved names carry none.
type Studio = EngineStudio & { slug: string; modality: string };
const studios: Studio[] = [
  { slug: "nuad-thai-spa", name: "Nuad Thai Spa", modality: "Massage", modalities: ["Massage"], rating: 4.8, reviewCount: 10,
    services: nuadServices, branches: [{ place: "Lazimpat, Kathmandu", services: null }, { place: "Thamel, Kathmandu", services: null }, { place: "Sanepa, Lalitpur", services: null }] },
  { slug: "sami-s-brow-and-lashes", name: "Sami's Brow and Lashes", modality: "Lashes & Brows", modalities: ["Lashes & Brows", "Nails"], rating: 4.6, reviewCount: 10,
    services: samiServices, branches: [{ place: "Bhaisepati, Lalitpur", services: null }] },
];

const text = (s: EngineService) => `${s.name} | ${s.category}`;
/** null = right; otherwise why not. */
function judge(c: Case) {
  const found = understand(c.search, studios).matches;
  const services = found.flatMap((m) => m.services);
  const banned = c.mustNotInclude ? services.filter((s) => new RegExp(c.mustNotInclude!, "i").test(text(s))) : [];
  if (banned.length) return `includes ${banned.map(text).slice(0, 3).join("; ")}`;
  if (c.expect === "nothing") return found.length ? `found ${services.slice(0, 3).map(text).join("; ") || found[0].studio.name}` : null;
  if (c.expect === "studio") return found.length === 1 && found[0].studio.slug === c.studio ? null : `studios: ${found.map((m) => m.studio.slug).join(", ") || "none"}`;
  return services.some((s) => new RegExp(c.service!, "i").test(text(s))) ? null : `found ${services.length} services, none right`;
}
function firstRight(c: Case) {
  const [top] = understand(c.search, studios).matches;
  return c.expect === "studio" ? top?.studio.slug === c.studio : !!top?.services[0] && new RegExp(c.service!, "i").test(text(top.services[0]));
}

const all = searches as Case[];
const sixty = all.filter((c) => c.group !== "Must not match");
const nothing = all.filter((c) => c.expect === "nothing");

describe("the 60 test searches", () => {
  const wrong = sixty.flatMap((c) => (judge(c) ? [`${c.search}: ${judge(c)}`] : []));
  const found = sixty.filter((c) => c.expect !== "nothing" && understand(c.search, studios).matches.length);
  const notFirst = found.filter((c) => !firstRight(c)).map((c) => c.search);
  console.log({ right: sixty.length - wrong.length + " of " + sixty.length, wrong, first: found.length - notFirst.length + " of " + found.length, notFirst });

  it("AC1: at least 57 of the 60 right", () => {
    expect(sixty).toHaveLength(60);
    expect(sixty.length - wrong.length).toBeGreaterThanOrEqual(57);
  });
  it("AC2: the right one first in 9 of 10", () => expect((found.length - notFirst.length) / found.length).toBeGreaterThanOrEqual(0.9));
  it("AC3: what today's rule finds is still found", () => {
    const today = sixty.filter((c) => c.expect === "service" && studios.some((st) =>
      todayMatches([st.name, st.modality, ...st.services.map(text)].join(" "), c.search) &&
      st.services.some((s) => todayMatches(text(s), c.search) && new RegExp(c.service!, "i").test(text(s)))));
    expect(today.length).toBeGreaterThan(10);
    expect(today.filter((c) => judge(c)).map((c) => c.search)).toEqual([]);
  });
  it("AC3: every word of every service name still finds its service", () => {
    const lost = studios.flatMap((st) => st.services.flatMap((s) =>
      text(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2)
        .filter((w) => !understand(w, studios).matches.some((m) => m.services.some((x) => x.name === s.name)))));
    expect([...new Set(lost)]).toEqual([]);
  });
  it("AC4: all 18 find nothing, and nothing banned turns up", () => {
    expect(nothing).toHaveLength(18);
    expect(all.filter((c) => c.expect === "nothing" || c.mustNotInclude).flatMap((c) => (judge(c) ? [`${c.search}: ${judge(c)}`] : []))).toEqual([]);
  });
});

describe("how the words were understood", () => {
  const ask = (q: string) => understand(q, studios);
  it("forgives a swap and says so", () => expect(ask("facail")).toMatchObject({ label: "Facial", changed: true, area: null }));
  it("leaves a fitting word alone", () => expect(ask("massage")).toMatchObject({ label: "Massage", changed: false }));
  it("matches from the start of a word only", () => expect(ask("eading").matches).toEqual([]));
  it("no words means everything", () => expect(ask("  ").matches).toHaveLength(2));
});

describe("AC5: place words", () => {
  const massage = { name: "Thai Massage", category: "Spa" };
  const facial = { name: "Gold Facial", category: "Skin" };
  const two: EngineStudio[] = [{ name: "Two Doors", services: [massage, facial],
    branches: [{ place: "Thamel, Kathmandu", services: [facial] }, { place: "Lazimpat, Kathmandu", services: [massage] }] }];

  it("a branch there that offers it", () =>
    expect(understand("massage in lazimpat", two)).toMatchObject({ area: "Lazimpat", label: "Massage", elsewhere: [], matches: [{ services: [massage] }] }));
  it("offered only at another branch, so elsewhere", () =>
    expect(understand("massage thamel", two)).toMatchObject({ area: "Thamel", matches: [], elsewhere: [{ services: [massage] }] }));
  it("nobody there", () => expect(understand("massage sanepa", two)).toMatchObject({ area: "Sanepa", matches: [], elsewhere: [{}] }));
  it("a place alone lists what is there", () => expect(understand("thamel", two)).toMatchObject({ label: null, matches: [{ services: [facial] }] }));
});

describe("searches outside the 60", () => {
  const ask = (q: string) => understand(q, studios);
  const names = (q: string) => ask(q).matches.flatMap((m) => m.services.map((s) => s.name));

  it("takes a place with its city, in either order", () => {
    for (const q of ["massage in lazimpat kathmandu", "massage kathmandu lazimpat"]) {
      expect(ask(q)).toMatchObject({ area: "Lazimpat", label: "Massage" });
      expect(ask(q).matches).not.toEqual([]);
    }
    expect(ask("thamel kathmandu").matches).toHaveLength(1);
    const apart = ask("massage lazimpat lalitpur");
    expect(apart.matches).toEqual([]);
    expect(apart.elsewhere).not.toEqual([]);
  });
  it("takes a treatment word together with another word", () => {
    expect(names("eyelash extension")).toContain("Classic Lash Extension");
    expect(ask("eyelash extension").matches.flatMap((m) => m.services).filter((s) => !/lash/i.test(text(s)))).toEqual([]);
    expect(names("deep tissue massage")).toContain("Deep Tissue (Add-on)");
  });
  it("shows everything for a blank search only", () => {
    expect(ask("").matches).toHaveLength(2);
    for (const q of ["\u{1F485}", "!!!", "-"]) expect(ask(q).matches).toEqual([]);
  });
  it("reads Nepali digits", () => {
    expect(names("\u096c\u0966")).toEqual(names("60"));
    expect(names("60")).not.toEqual([]);
  });
  it("ignores common extra words", () => {
    for (const [q, plain] of [["massage near me", "massage"], ["spa near me", "spa"], ["best massage", "massage"], ["facial price", "facial"], ["cheap facial", "facial"], ["facial prices", "facial"]]) {
      expect(names(q)).toEqual(names(plain));
      expect(names(q)).not.toEqual([]);
    }
    expect(ask("best thamel")).toMatchObject({ area: "Thamel", label: null });
    for (const q of ["near me", "best", "cheap price"]) expect(ask(q).matches).toEqual([]);
  });
  it("keeps an ignored word that starts a word in a name", () => {
    const best = [{ name: "Studio", services: [{ name: "Best Glow", category: "Skin" }, { name: "Facial", category: "Skin" }], branches: [] }];
    expect(understand("best", best).matches[0].services.map((s) => s.name)).toEqual(["Best Glow"]);
  });
  it("still finds nothing", () => {
    for (const q of ["text message", "car wash", "massage and facial"]) expect(ask(q).matches).toEqual([]);
  });
});

it("AC6: under 50 ms for 230 services", () => {
  const big = [{ ...studios[0], services: [...nuadServices, ...samiServices].slice(0, 230) }];
  expect(big[0].services).toHaveLength(230);
  const times = ["massage", "messages lazimpat", "kapal katne", "dentist clinic near thamel"].map((q) => {
    understand(q, big);
    const t = performance.now();
    understand(q, big);
    return Math.round((performance.now() - t) * 10) / 10;
  });
  console.log({ services: big[0].services.length, ms: times });
  expect(Math.max(...times)).toBeLessThan(50);
});
