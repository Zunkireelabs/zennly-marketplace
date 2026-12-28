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

describe("ZMKT-201: Nepali in English letters, and short studio names", () => {
  /** Finds something, and every service found is of that kind. */
  const only = (queries: string[], kind: RegExp) => {
    for (const q of queries) {
      const services = understand(q, studios).matches.flatMap((m) => m.services);
      expect(services, q).not.toEqual([]);
      expect(services.filter((s) => !kind.test(text(s))).map(text), q).toEqual([]);
    }
  };

  it("reads other spellings of the same word, inside a phrase too", () => {
    only(["tel maalish", "khutta maalis", "tauko maalish"], /massage|reflexology|head\/back/i);
    only(["kaapal kaatne", "kapal katney"], /\bcut\b|hair trim/i);
    only(["dhaad dukhyo", "kandha dukhne"], /deep tissue|pain release|head\/back/i);
    only(["anuhaar saafa"], /facial/i);
    only(["daari katnu"], /beard/i);
    only(["kapaal jharna"], /hair fall/i);
    only(["akhi bhau", "aankhi bhaun banaune"], /brow/i);
  });
  it("skips joining words", () => {
    only(["khutta ko maalish", "goda ko malis"], /foot|reflexology/i);
    only(["bacha kapal katne", "bachha ko kapal katne"], /for kids/i);
    expect(understand("thamel ma malish", studios)).toMatchObject({ area: "Thamel", label: "Massage" });
  });
  it("lets an everyday verb pass, and keeps the meaning where the verb decides it", () => {
    only(["kapal katne garne"], /\bcut\b|hair trim/i);
    only(["kapal rang garaune", "kapal rang lagaune"], /colou?r|highlight|balayage|ombre|root/i);
    only(["kapal banaunu", "kapal banaune garnu"], /blow ?dry|hair set|up style|curl|hair wash/i);
    only(["daag hataune"], /pigment/i);
    only(["chauri hataune garna"], /ageing|retinol/i);
    only(["raun hataune"], /wax/i);
  });
  it("finds nothing for verbs alone or with an unknown thing", () => {
    for (const q of ["garne", "banaune thamel", "gadi banaune", "ghar banaune", "ko"]) expect(understand(q, studios).matches, q).toEqual([]);
  });
  it("reads an unlisted phrase word by word: the body part and the treatment both decide", () => {
    const foot = /foot|feet|pedicure|pedi|leg|gel polish/i;
    const hand = /hand|manicure|mani|arm|gel polish/i;
    only(["khutta massage", "foot malis", "khutta dukheko"], /(foot|feet).*(massage|reflexology)|foot reflexology/i);
    only(["haat malis", "haat ko massage"], /hand reflexology/i);
    only(["tauko massage"], /head/i);
    only(["kandha malis", "ghati ko malis", "ghati dukhyo"], /shoulder/i);
    only(["dhad massage", "pithyu malis", "kamar pain"], /deep tissue|pain release|back/i);
    only(["khutta nang"], foot);
    only(["haat nang rang"], hand);
    only(["nang lamo"], /extension/i);
    only(["parela lamo", "lash lamo"], /lash/i);
    only(["kapal colour", "kapal safa", "kapal upachar", "hair upachar"], /hair|colou?r|highlight|balayage|ombre|root|keratin|botox|smoothen|plex|maavi|nanoplastia|l.oreal/i);
    only(["anuhar clean", "face safa", "anuhar upachar"], /facial/i);
    only(["jiu safa"], /scrub|body/i);
    only(["oth rang"], /lip/i);
    only(["bhau rang"], /tint|brow/i);
    only(["khutta raun", "haat wax", "kakhi wax"], /wax/i);
    only(["garbhawati khutta malis"], /pregnancy.*foot/i);
    only(["bachha ko kapal"], /for kids/i);
  });
  it("finds nothing for describing words alone, unknown words, unlisted verbs and untreated parts", () => {
    for (const q of ["safa", "lamo", "rang", "lamo rang", "dukheko", "upachar", "katne", "pet dukheko", "daat dukheko", "kaan dukheko",
      "gadi ko rang", "ghar safa", "bhada safa", "luga dhune", "kapal dhune", "kapal nuhaune", "kukur ko kapal", "tauko ko kapal"]) {
      expect(understand(q, studios).matches, q).toEqual([]);
    }
  });
  it("lets other helper verbs pass, in both scripts", () => {
    only(["kapal rang garnu paryo", "kapal rang garnuparyo", "kapal rang garidinus", "kapal rang garaidinus", "kapal rang lagaidinu", "kapal rang gari dinus", "kapal ma rang milaune", "malai kapal rang chahiyo"], /colou?r|highlight|balayage|ombre|root/i);
    only(["कपाल रंगाउने", "कपाल रङ्गाउनु पर्‍यो", "कपाल रंग गर्न सकिन्छ"], /colou?r|highlight|balayage|ombre|root/i);
    only(["kapal katnu sakincha", "kapal kataunu paryo", "कपाल काट्नु चाहियो", "कपाल कटाउने"], /\bcut\b|hair trim/i);
    only(["khutta malis paincha", "खुट्टा मालिस मिलाउनु"], /foot/i);
  });
  it("splits ko, lai and ma written onto a known word", () => {
    only(["khuttako malis", "khuttama massage", "खुट्टाको मालिस"], /foot/i);
    only(["kapallai rang"], /colou?r|highlight|balayage|ombre|root/i);
    expect(understand("thamelma malish", studios)).toMatchObject({ area: "Thamel", label: "Massage" });
    expect(understand("nuadma", studios).matches[0]?.studio.name).toBe("Nuad Thai Spa");
    for (const q of ["cinema", "karma", "coma", "diploma", "gadiko", "gharma"]) expect(understand(q, studios).matches, q).toEqual([]);
  });
  it("does not turn a Nepali word into a studio's name", () => {
    for (const q of ["sati", "kami", "mami", "dami", "sani", "samma", "thau", "thaun"]) expect(understand(q, studios).matches, q).toEqual([]);
  });
  it("lets a describing word pass when the body part and the treatment are clear", () => {
    only(["khutta safa massage", "khutta ko ramro malis"], /foot/i);
    only(["kapal ramro rang garne"], /colou?r|highlight|balayage|ombre|root/i);
    for (const q of ["safa massage gadi", "ramro kapal", "ghar safa garnu paryo", "gadi ko rang garaunu"]) expect(understand(q, studios).matches, q).toEqual([]);
  });
  it("takes a doubled letter or a y ending as the same short studio name", () => {
    for (const q of ["nuaad", "nuadd"]) expect(understand(q, studios).matches[0]?.studio.name, q).toBe("Nuad Thai Spa");
    for (const q of ["sammi", "sammy", "samy"]) expect(understand(q, studios).matches.map((m) => m.studio.name), q).toEqual(["Sami's Brow and Lashes"]);
  });
  it("corrects a 4-letter studio name, and nothing else", () => {
    for (const q of ["naud", "nuat", "naud thai"]) expect(understand(q, studios).matches[0]?.studio.name, q).toBe("Nuad Thai Spa");
    expect(understand("smai", studios).matches.map((m) => m.studio.name)).toEqual(["Sami's Brow and Lashes"]);
    for (const q of ["nad", "bash", "car wash"]) expect(understand(q, studios).matches, q).toEqual([]);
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
