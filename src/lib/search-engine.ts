/**
 * ZMKT-196: what did the person mean, and who offers it. Plain module, for server and browser.
 * The treatment words live in search-words.json; studios with their services come in from the caller.
 */
import { norm } from "./fold";
import { compareByRating } from "./rating";
import data from "./search-words.json";

export type EngineService = { name: string; category: string };

export type EngineStudio<S extends EngineService = EngineService> = {
  name: string;
  rating?: number | null;
  reviewCount?: number | null;
  modalities?: readonly string[];
  /** Neighbourhood names, so they can be recognised in the typed words. */
  areas?: readonly string[];
  /** Only what search may offer (see isSearchable). */
  services: readonly S[];
  /** `place` is the branch's address and area text. `services: null` = not known for this branch: all of the studio's. */
  branches: readonly { place: string; services: readonly S[] | null }[];
};

export type Match<T, S> = { studio: T; services: S[] };

export type Understood<T, S> = {
  matches: Match<T, S>[];
  /** Set only when nobody in `area` offers it: the same search without the area. */
  elsewhere: Match<T, S>[];
  /** The treatment's label, else the words searched for; null when there were none. */
  label: string | null;
  /** The narrowest place typed (a neighbourhood before its city). */
  area: string | null;
  changed: boolean;
};

// Apostrophes are dropped first, so "Sami's" and "samis" are the same word.
const split = (s: string) => norm(s.replace(/['’]/g, "")).split(" ").filter(Boolean);
const joined = (s: string) => split(s).join("");

/** Every run of words from some word to the end, without spaces: matching starts at a word, and "haircut" finds "Hair Cut". */
const tails = (text: string) => split(text).map((_, i, all) => all.slice(i).join(""));
const starts = (hay: string[], word: string) => hay.some((t) => t.startsWith(word));

/** The words as typed, and with each choice of neighbours joined ("eye brow" -> "eyebrow"). */
const joinings = (words: string[]): string[][] =>
  words.length < 2
    ? [words]
    : joinings(words.slice(1)).flatMap((rest) => [[words[0], ...rest], [words[0] + rest[0], ...rest.slice(1)]]);

const treatments = data.treatments.map((t) => ({
  label: t.label,
  // The pattern's top-level choices, in the file's order: the first ones are the closest, and are listed first.
  match: t.match.split(/\|(?![^()]*\))/).map((part) => new RegExp(part, "i")),
  words: [t.label, ...t.en, ...t.romanNepali, ...t.nepali],
  terms: new Set([t.label, ...t.en, ...t.romanNepali, ...t.nepali].map(joined)),
}));
const exactOnly = new Set(data.exactOnly.flatMap(split));

/** Words people add that say nothing about the treatment. */
const IGNORED = ["near me", "best", "cheap", "price", "prices"].map(split);

/** Nepali digits (U+0966 to U+096F) read as 0-9. Here and not in norm, which today's live search uses. */
const latinDigits = (s: string) => s.replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x966));

/** Without the ignored words, except one that starts a word in a studio or service name. */
function dropIgnored(words: string[], names: string[]) {
  const kept: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const extra = IGNORED.find((e) => e.every((w, j) => words[i + j] === w) && !starts(names, e.join("")));
    if (extra) i += extra.length - 1;
    else kept.push(words[i]);
  }
  return kept;
}

/** Edits between two words; two swapped neighbours count as one. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** A word that fits nothing as typed becomes the closest known word of 5+ letters, if close enough. */
function correct(words: string[], hay: string[], known: string[]): string[] {
  const fits = (w: string) => starts(hay, w) || exactOnly.has(w);
  return words.map((word, i) => {
    const pairFits = (a?: string, b?: string) => !!a && !!b && fits(a + b);
    if (word.length < 4 || fits(word) || pairFits(words[i - 1], word) || pairFits(word, words[i + 1])) return word;
    let best = word;
    let bestDistance = (word.length <= 6 ? 1 : 2) + 1;
    for (const target of known) {
      if (Math.abs(target.length - word.length) >= bestDistance) continue;
      const d = distance(word, target);
      if (d < bestDistance) [best, bestDistance] = [target, d];
    }
    return best;
  });
}

type Place = { name: string; city?: boolean; spellings: string[] };

/** Takes every place name out of the words, each with an "in"/"at"/"near" before it. */
function takePlaces(words: string[], places: Place[]) {
  const found: Place[] = [];
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    let place: Place | undefined;
    let end = words.length;
    for (; end > i; end--) {
      const typed = words.slice(i, end).join("");
      if ((place = places.find((p) => p.spellings.includes(typed)))) break;
    }
    if (!place) {
      rest.push(words[i]);
      continue;
    }
    if (["in", "at", "near"].includes(rest.at(-1) ?? "")) rest.pop();
    found.push(place);
    i = end - 1;
  }
  // Neighbourhoods first, so the first is the narrowest.
  found.sort((a, b) => Number(!!a.city) - Number(!!b.city));
  return { areas: found.map((p) => p.name), rest };
}

/** 0 the exact name, 1 the words are in the service's name, 2 its treatment, 3 found through category or studio name,
 *  4 some words are its own and the others are treatment words that fit it. */
function rank<T extends EngineStudio<S>, S extends EngineService>(studios: readonly T[], words: string[], areas: string[]) {
  const whole = words.join("");
  const ways = joinings(words);
  const named = treatments.filter((t) => t.terms.has(whole));
  /** Where the pattern of a treatment that lists this word matches the service; -1 when none does. */
  const choiceFor = (list: typeof treatments, text: string) =>
    Math.min(...list.map((t) => t.match.findIndex((r) => r.test(text))).filter((i) => i >= 0));
  const listing = (word: string) => treatments.filter((t) => t.terms.has(word));
  const found: (Match<T, S> & { tier: number })[] = [];

  for (const studio of studios) {
    let services: readonly S[] = studio.services;
    /** Set when what the branches there offer is known. */
    let known = false;
    if (areas.length) {
      const there = studio.branches.filter((b) => areas.every((a) => isIn(b.place, a)));
      if (!there.length) continue;
      known = there.every((b) => b.services);
      if (known) services = [...new Set(there.flatMap((b) => b.services ?? []))];
    }
    if (!words.length) {
      // It has services, but none of them there: not a match there.
      if (known && !services.length && studio.services.length) continue;
      found.push({ studio, services: [...services], tier: 0 });
      continue;
    }

    const studioTails = tails(studio.name);
    const studioNamed = ways.some((way) => way.every((w) => starts(studioTails, w)));
    const modalities = tails((studio.modalities ?? []).join(" "));

    const rankServices = (list: readonly S[]) =>
      list.flatMap((service) => {
        const name = tails(service.name);
        const own = [...name, ...tails(service.category)];
        const text = `${service.name} | ${service.category}`;
        const literal = (w: string) => starts(own, w) || starts(studioTails, w);
        /** Every word is in the service's or studio's text, or is a treatment word that fits it; at least one is about the service. */
        const byWord = () =>
          ways
            .filter((way) => way.some((w) => starts(own, w) || choiceFor(listing(w), text) < Infinity))
            .map((way) => way.map((w) => (literal(w) ? 0 : choiceFor(listing(w), text))))
            .map((choices) => Math.max(...choices))
            .reduce((best, c) => Math.min(best, c), Infinity);

        let tier = 4;
        let choice = 0;
        if (joined(service.name) === whole) tier = 0;
        else if (ways.some((way) => way.every((w) => starts(name, w)))) tier = 1;
        else if ((choice = choiceFor(named, text)) < Infinity) tier = 2;
        else if (ways.some((way) => way.some((w) => starts(own, w)) && way.every(literal))) [tier, choice] = [3, 0];
        else if ((choice = byWord()) === Infinity) return [];
        return [{ service, tier, choice: tier === 2 || tier === 4 ? choice : 0 }];
      });
    const ranked = rankServices(services);
    ranked.sort((a, b) => a.tier - b.tier || a.choice - b.choice);

    const byModality = ways.some((way) => way.every((w) => starts(modalities, w)));
    if (!ranked.length && !studioNamed && !byModality) continue;
    // Offered by this studio, only not at the branches there. Its name, or a kind no service carries, still counts.
    if (known && !ranked.length && !studioNamed && rankServices(studio.services).length) continue;
    found.push({ studio, services: ranked.map((r) => r.service), tier: studioNamed ? 0 : (ranked[0]?.tier ?? 3) });
  }

  found.sort((a, b) => a.tier - b.tier || compareByRating(a.studio, b.studio));
  return { matches: found.map(({ studio, services }) => ({ studio, services })), treatment: named[0]?.label };
}

/** Is this branch's address and area text in that place? */
export const isIn = (place: string, area: string) => starts(tails(place), joined(area));

export function understand<S extends EngineService, T extends EngineStudio<S>>(
  query: string,
  studios: readonly T[]
): Understood<T, S> {
  // shortcut: joinings double per word, so only the first 8 words count; raise if real searches run longer.
  const all = split(latinDigits(query)).slice(0, 8);
  const names = studios.flatMap((s) => [s.name, ...s.services.map((x) => x.name)]).flatMap(tails);
  const typed = dropIgnored(all, names);
  // Only a blank search means everything: symbols, or only ignored words, find nothing.
  if (!typed.length && query.trim()) {
    return { matches: [], elsewhere: [], label: null, area: null, changed: false };
  }

  const places = [
    ...data.places.map((p) => ({ name: p.name, city: p.city, spellings: [joined(p.name), joined(p.nepali)] })),
    ...studios.flatMap((s) => s.areas ?? []).map((name) => ({ name, spellings: [joined(name)] })),
  ];
  const texts = [
    ...studios.flatMap((s) => [s.name, ...(s.modalities ?? []), ...s.services.flatMap((x) => [x.name, x.category])]),
    ...treatments.flatMap((t) => t.words),
    ...places.flatMap((p) => [p.name, ...data.places.filter((d) => d.name === p.name).map((d) => d.nepali)]),
  ];
  const hay = texts.flatMap(tails);
  const known = [...new Set(texts.flatMap(split))].filter((w) => w.length >= 5 && !exactOnly.has(w));

  const words = correct(typed, hay, known);
  const changed = words.join(" ") !== typed.join(" ");
  const { areas, rest } = takePlaces(words, places);
  const { matches, treatment } = rank<T, S>(studios, rest, areas);
  const elsewhere = areas.length && !matches.length ? rank<T, S>(studios, rest, []).matches : [];

  return { matches, elsewhere, label: treatment ?? (rest.join(" ") || null), area: areas[0] ?? null, changed };
}
