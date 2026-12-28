import { beforeEach, describe, expect, it, vi } from "vitest";

/** ZMKT-198: the website's and the app's search, as they are, over the engine. Only bookX and the database are faked. */
vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ providers: vi.fn(), live: vi.fn(), closed: vi.fn() }));
vi.mock("./providers-data", () => ({ getProviders: fake.providers, getProvider: vi.fn() }));
vi.mock("./booking/engine-live-services", async (original) => ({
  ...(await original<object>()),
  fetchLiveServices: async (org: string) => fake.live(org),
  peekLiveServices: (org: string) => fake.live(org),
}));
vi.mock("./booking/engine-data", async (original) => ({ ...(await original<object>()), fetchEngineClosedRanges: fake.closed }));
vi.mock("./booking/engine-flag", () => ({ isEngineActive: () => true, engineBookingEnabled: () => true }));

import { appSearch } from "./app/studios";
import type { Provider, Service } from "./providers";
import { searchStudios } from "./search";
import names from "./search-engine.names.json";
import searches from "./search-engine.searches.json";
import words from "./search-words.json";
import { studioBranches } from "./studio-branches";

const SAMI = ["Add-On Threading", "Brows", "Cosmetic Brow Tattoo (SPMU)", "Cosmetic Brow Touch Ups", "Lash Extensions - Full Set",
  "Lash Lift / Tint", "Lip Blush", "Mani & Pedi", "Nail Refills", "Nails", "Value Pack (Brows & Lashes)"];
const service = ([name, category]: [string, string]): Service => ({ id: name, name, category, durations: [60], price: 100, description: "" });
const nuad = Object.entries(names["nuad-thai-spa"]).map(service);
const sami = Object.entries(names["sami-s-brow-and-lashes"]).map(service);
const offers: Record<string, Service[]> = {
  nuad: nuad.filter((s) => !SAMI.includes(s.category) && !/voucher/i.test(`${s.name}${s.category}`)),
  sami: [...new Map([...nuad, ...sami].filter((s) => SAMI.includes(s.category.trim())).map((s) => [s.name, s])).values()],
};

const provider = (slug: string, org: string, name: string, modalities: string[], rating: number) =>
  ({ slug, name, city: "Kathmandu", region: "Nepal", location: "Lazimpat", address: "Stored road", modality: modalities[0], modalities,
    intro: [], rating, reviewCount: 10, isNew: false, image: "", engineProviderId: org, fromPrice: 999, serviceCategories: ["Stored"],
    services: [service(["Stored ritual", "Stored"])] }) as unknown as Provider;
const PROVIDERS = [
  provider("sami-s-brow-and-lashes", "sami", "Sami's Brow and Lashes", ["Lashes & Brows", "Nails"], 4.6),
  provider("nuad-thai-spa", "nuad", "Nuad Thai Spa", ["Massage"], 4.8),
];

/** Branch names per studio. No branch links: every service at every branch, unless a test says otherwise. */
const BRANCHES: Record<string, string[]> = { nuad: ["Lazimpat", "Thamel", "Sanepa"], sami: ["Bhaisepati"] };
const id = (name: string) => studioBranches["nuad-thai-spa"].find((b) => b.name === name)!.id!;
function live(org: string, services = offers[org], excludedByBranch: Record<string, string[]> = {}) {
  const branches = BRANCHES[org].map((name) => ({ id: id(name), name, address: `${name} road` }));
  return {
    services,
    serviceCategories: [],
    fromPrice: 100,
    branchHours: null,
    branchDetails: branches.map((branch) => ({ branch, hours: { weekly: [], openTime: "00:00", closeTime: "23:59" } })),
    seed: { org: {}, branches, services: services.map((s) => ({ id: s.id, category: s.category })), links: [], excludedByBranch },
    cancelCutoffHours: null,
    rescheduleCutoffHours: null,
  };
}

beforeEach(() => {
  fake.providers.mockReset().mockImplementation(async () => structuredClone(PROVIDERS));
  fake.live.mockReset().mockImplementation((org: string) => live(org));
  fake.closed.mockReset().mockResolvedValue([]);
});

const web = (what: string, where = "") => searchStudios({ what, where });
const app = (what: string, over: Partial<Parameters<typeof appSearch>[0]> = {}) => appSearch({ where: "", what, openNow: false, ...over });
const slugs = (list: { slug: string }[]) => list.map((s) => s.slug);

type Case = (typeof searches)[number] & { service?: string; studio?: string; mustNotInclude?: string };
const all = searches as Case[];
const sixty = all.filter((c) => c.group !== "Must not match");

function right(c: Case, found: Awaited<ReturnType<typeof app>>["studios"]) {
  const text = found.flatMap((s) => s.services.map((x) => `${x.name} | ${x.category}`));
  if (c.mustNotInclude && text.some((t) => new RegExp(c.mustNotInclude!, "i").test(t))) return false;
  if (c.expect === "nothing") return found.length === 0;
  if (c.expect === "studio") return found.length === 1 && found[0].slug === c.studio;
  return text.some((t) => new RegExp(c.service!, "i").test(t));
}

describe("AC1 and AC2: the 60 searches", () => {
  it("at least 57 right in the app and on the website, and the same studios in the same order", async () => {
    const wrong: string[] = [];
    for (const c of sixty) {
      const [a, w] = [await app(c.search), await web(c.search)];
      expect([c.search, slugs(w.results), slugs(w.elsewhere)]).toEqual([c.search, slugs(a.studios), slugs(a.elsewhere)]);
      if (!right(c, a.studios)) wrong.push(c.search);
    }
    console.log({ right: `${sixty.length - wrong.length} of ${sixty.length}`, wrong });
    expect(sixty).toHaveLength(60);
    expect(sixty.length - wrong.length).toBeGreaterThanOrEqual(57);
  });
  it("all 18 nothing searches find nothing in both", async () => {
    const nothing = all.filter((c) => c.expect === "nothing");
    expect(nothing).toHaveLength(18);
    for (const c of nothing) expect([c.search, (await app(c.search)).studios, (await web(c.search)).results]).toEqual([c.search, [], []]);
  });
});

describe("AC4: places", () => {
  // Thamel does no facials.
  const facialElsewhere = () =>
    fake.live.mockImplementation((org: string) => live(org, offers[org], org === "nuad" ? { [id("Thamel")]: [...new Set(offers.nuad.filter((s) => /facial/i.test(`${s.name} ${s.category}`)).map((s) => s.category))] } : {}));

  it("a branch there that offers it: only the branches there", async () => {
    const a = await app("massage in thamel", { branches: true });
    expect(a).toMatchObject({ understood: { what: "Massage", area: "Thamel", changed: false }, elsewhere: [] });
    expect(a.studios.map((s) => [s.slug, s.branches!.map((b) => b.name)])).toEqual([["nuad-thai-spa", ["Thamel"]]]);
    expect((await web("massage in thamel")).area).toBe("Thamel");
  });
  it("nobody there: studios empty, elsewhere filled with all its branches", async () => {
    facialElsewhere();
    const a = await app("facial thamel", { branches: true });
    expect([a.studios, slugs(a.elsewhere)]).toEqual([[], ["nuad-thai-spa"]]);
    expect(a.elsewhere[0].branches).toHaveLength(3);
    const w = await web("facial thamel");
    expect([w.results, slugs(w.elsewhere)]).toEqual([[], ["nuad-thai-spa"]]);
  });
  it("a typed place wins over Where; with none typed Where filters as before", async () => {
    expect(slugs((await app("massage thamel", { where: "Pokhara" })).studios)).toEqual(["nuad-thai-spa"]);
    expect(slugs((await web("massage thamel", "Pokhara")).results)).toEqual(["nuad-thai-spa"]);
    expect((await app("massage", { where: "Pokhara" })).studios).toEqual([]);
    expect((await web("massage", "Pokhara")).results).toEqual([]);
  });
  it("branch data missing: the studio is still found by place", async () => {
    fake.live.mockImplementation((org: string) => ({ ...live(org), branchDetails: null, seed: null }));
    expect(slugs((await app("massage thamel")).studios)).toEqual(["nuad-thai-spa"]);
    expect(slugs((await web("massage thamel")).results)).toEqual(["nuad-thai-spa"]);
  });
  it("applies a picked treatment to elsewhere too", async () => {
    facialElsewhere();
    const a = await app("facial thamel", { treatment: "facial" });
    expect(a.studios).toEqual([]);
    expect(a.elsewhere[0].services.filter((s) => !/facial/i.test(`${s.name} ${s.category}`))).toEqual([]);
  });
  /** Thamel does none of the services `what` matches. */
  const notAtThamel = (what: RegExp) =>
    fake.live.mockImplementation((org: string) =>
      live(org, offers[org], org === "nuad" ? { [id("Thamel")]: [...new Set(offers.nuad.filter((s) => what.test(`${s.name} ${s.category}`)).map((s) => s.category))] } : {}));
  const only = (list: { services: { name: string; category: string }[] }[], what: RegExp) =>
    list.every((s) => s.services.length > 0 && s.services.every((x) => what.test(`${x.name} ${x.category}`)));

  it("a kind of studio matches, but the branch there doesn't do it: elsewhere, with those services", async () => {
    // Everything the engine calls a massage.
    notAtThamel(new RegExp(words.treatments.find((t) => t.label === "Massage")!.match, "i"));
    const a = await app("massage thamel");
    expect([a.studios, slugs(a.elsewhere)]).toEqual([[], ["nuad-thai-spa"]]);
    expect(only(a.elsewhere, new RegExp(words.treatments.find((t) => t.label === "Massage")!.match, "i"))).toBe(true);
    const w = await web("massage thamel");
    expect([w.results, slugs(w.elsewhere)]).toEqual([[], ["nuad-thai-spa"]]);
    // The studio's own name still finds it there.
    expect(slugs((await app("nuad thamel")).studios)).toEqual(["nuad-thai-spa"]);
    expect(slugs((await web("nuad thamel")).results)).toEqual(["nuad-thai-spa"]);
  });
  it("a place and a picked treatment the branch there doesn't do: elsewhere", async () => {
    notAtThamel(/facial/i);
    const a = await app("thamel", { treatment: "facial" });
    expect([a.studios, slugs(a.elsewhere)]).toEqual([[], ["nuad-thai-spa"]]);
    expect(only(a.elsewhere, /facial/i)).toBe(true);
  });
  it("a kind of studio no service carries is still found there", async () => {
    fake.providers.mockImplementation(async () => [{ ...structuredClone(PROVIDERS[1]), modalities: ["Zzyzx"] }]);
    expect(slugs((await app("zzyzx thamel")).studios)).toEqual(["nuad-thai-spa"]);
    expect(slugs((await web("zzyzx thamel")).results)).toEqual(["nuad-thai-spa"]);
  });
  it("all its services means all at the branches there; elsewhere the whole studio's", async () => {
    // A name no service carries, so the studio is found by name with no service singled out.
    fake.providers.mockImplementation(async () => [{ ...structuredClone(PROVIDERS[1]), name: "Zzyzx Rooms" }]);
    notAtThamel(/facial/i);
    for (const treatment of [undefined, "massage"]) {
      const [there] = (await app("zzyzx thamel", { treatment })).studios;
      const [whole] = (await app("zzyzx", { treatment })).studios;
      expect(there.services.length).toBeGreaterThan(0);
      expect(there.services.filter((s) => /facial/i.test(`${s.name} ${s.category}`))).toEqual([]);
      if (!treatment) expect(whole.services.length).toBeGreaterThan(there.services.length);
    }
    const none = await app("zzyzx thamel", { treatment: "facial" });
    expect([none.studios, slugs(none.elsewhere)]).toEqual([[], ["nuad-thai-spa"]]);
    expect(only(none.elsewhere, /facial/i)).toBe(true);
  });
  it("open now in the area asks only the branches there", async () => {
    await app("massage thamel", { openNow: true });
    expect(fake.closed.mock.calls.map((c) => c[0])).toEqual([id("Thamel")]);
  });
});

describe("AC5: the app's answer", () => {
  it("keeps every field and adds only understood and elsewhere", async () => {
    const a = await app("massage", { branches: true });
    expect(Object.keys(a).sort()).toEqual(["elsewhere", "incomplete", "studios", "understood"]);
    expect(Object.keys(a.studios[0]).sort()).toEqual(["areas", "branchCount", "branches", "city", "fromPrice", "image", "isNew", "lat", "live", "lng", "location",
      "modalities", "modality", "name", "rating", "region", "reviewCount", "services", "slug"]);
    expect(Object.keys(a.studios[0].services[0]).sort()).toEqual(["category", "description", "id", "minutes", "name", "price", "title", "treatments"]);
    expect(await app("")).toMatchObject({ understood: null, elsewhere: [] });
  });
});

describe("ZMKT-202: branchCount", () => {
  const counts = (list: { slug: string; branches?: unknown[]; branchCount?: number }[]) => list.map((s) => [s.slug, s.branches?.length, s.branchCount]);

  it("is the studio's full number, with and without a typed area, in studios and elsewhere", async () => {
    expect(counts((await app("massage", { branches: true })).studios)).toEqual([["nuad-thai-spa", 3, 3]]);
    expect(counts((await app("massage thamel", { branches: true })).studios)).toEqual([["nuad-thai-spa", 1, 3]]);
    // Thamel does no facial, so the studio comes back under elsewhere.
    fake.live.mockImplementation((org: string) =>
      live(org, offers[org], org === "nuad" ? { [id("Thamel")]: [...new Set(offers.nuad.filter((s) => /facial/i.test(`${s.name} ${s.category}`)).map((s) => s.category))] } : {}));
    expect(counts((await app("facial thamel", { branches: true })).elsewhere)).toEqual([["nuad-thai-spa", 3, 3]]);
  });
  it("is left out without branches=true, or when the branches aren't known", async () => {
    expect((await app("massage thamel")).studios[0]).not.toHaveProperty("branchCount");
    fake.live.mockImplementation((org: string) => ({ ...live(org), branchDetails: null }));
    const unread = await app("massage", { branches: true });
    expect(unread.studios[0]).not.toHaveProperty("branchCount");
    fake.live.mockReturnValue(null);
    expect((await app("nuad", { branches: true })).studios[0]).not.toHaveProperty("branchCount");
  });
});

describe("AC6: bookX not answering", () => {
  it("says incomplete, and the app uses nothing stored", async () => {
    fake.live.mockReturnValue(null);
    expect(await app("stored ritual")).toMatchObject({ studios: [], elsewhere: [], incomplete: true });
    const byName = await app("nuad thamel", { branches: true });
    expect(byName).toMatchObject({ incomplete: true, studios: [{ slug: "nuad-thai-spa", services: [], branches: [] }] });
    expect(JSON.stringify(byName)).not.toContain("Stored ritual");
    expect(slugs((await web("stored ritual")).results)).toEqual(["nuad-thai-spa", "sami-s-brow-and-lashes"]);
  });
});

it("AC8: searchStudios stays under 50 ms for 230 services", async () => {
  const many = [...offers.nuad, ...offers.sami].slice(0, 230);
  fake.providers.mockImplementation(async () => [structuredClone(PROVIDERS[1])]);
  const copy = live("nuad", many);
  fake.live.mockReturnValue(copy);
  expect(many).toHaveLength(230);
  const times: number[] = [];
  // The fastest of five, so a busy machine doesn't fail it.
  for (const q of ["massage", "messages lazimpat", "kapal katne", "dentist clinic near thamel"]) {
    const runs: number[] = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      await web(q);
      runs.push(performance.now() - start);
    }
    times.push(Math.round(Math.min(...runs) * 10) / 10);
  }
  console.log({ ms: times });
  expect(Math.max(...times)).toBeLessThan(50);
});

describe("ZMKT-200: what a results card is given", () => {
  it("up to 3 rows, the searched branch and its pin", async () => {
    const { results } = await web("massage lazimpat");
    expect(results[0].services!.length).toBeLessThanOrEqual(3);
    expect(results[0].branches).toEqual([{ name: "Lazimpat", city: "Kathmandu", km: null }]);
    expect(results[0].branch).toBe("lazimpat");
    expect(results[0].lat).toBeCloseTo(27.7304, 3);
  });
  it("Elsewhere: outlets nearest first, with the distance from the searched area", async () => {
    const found = await web("lash extensions thamel");
    expect(found.results).toEqual([]);
    const [sami] = found.elsewhere;
    expect(sami.branch).toBe("lazimpat");
    // One outlet on both sides, so the listed pin is used: Thamel to Lazimpat is about 2 km.
    expect(sami.branches![0].km).toBeCloseTo(2.2, 0);
  });
  it("a studio's name is not a treatment; an empty search is given nothing new", async () => {
    expect((await web("nuad")).byName).toBe(true);
    expect((await web("massage")).byName).toBe(false);
    const { results } = await web("");
    expect(results.every((r) => !r.services && !r.branches && !r.branch)).toBe(true);
  });
});

describe("ZMKT-200: a place picked in Where works like one typed in What", () => {
  /** Nuad's Thamel outlet does no massage. */
  const noMassageInThamel = () =>
    fake.live.mockImplementation((org: string) =>
      live(org, offers[org], org === "nuad" ? { [id("Thamel")]: [...new Set(offers.nuad.map((s) => s.category))] } : {}),
    );
  it("Elsewhere when nobody there offers it", async () => {
    const found = await web("lash extensions", "Thamel");
    expect([found.area, found.results.length, slugs(found.elsewhere)]).toEqual(["Thamel", 0, ["sami-s-brow-and-lashes"]]);
  });
  it("a treatment the outlet there doesn't do: not listed there, Elsewhere with the other outlets, nearest first", async () => {
    noMassageInThamel();
    const found = await web("massage", "Thamel, Nepal");
    expect(found.results).toEqual([]);
    const nuadCard = found.elsewhere.find((s) => s.slug === "nuad-thai-spa")!;
    expect(nuadCard.branches!.map((b) => b.name)).toEqual(["Lazimpat", "Sanepa"]);
    expect(nuadCard.branch).toBe("lazimpat");
  });
  it("a city in Where lists its studios; a place the engine doesn't know stays empty", async () => {
    expect((await web("massage", "Kathmandu, Nepal")).results.length).toBeGreaterThan(0);
    const none = await web("massage", "Pokhara");
    expect([none.area, none.results, none.elsewhere]).toEqual([null, [], []]);
  });
  it("a place typed in What beats Where", async () => {
    expect((await web("massage lazimpat", "Thamel")).area).toBe("Lazimpat");
  });
});
