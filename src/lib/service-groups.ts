/** Service names with the length taken out, for the app's studio page and the website's search cards. */
import type { Service } from "./providers";

/** 0 in bookX means no price is set. */
export const price = (value: number) => (value > 0 ? value : null);

export const option = (s: Service) => ({ id: s.id, name: s.name, minutes: s.durations[0], price: price(s.price), description: s.description });

/** A length written in a name: "60 min", "(90 mins)", "- 1 hour". */
const LENGTH = /[([]?\s*\b\d+(?:\.\d+)?\s*(?:minutes?|mins?|hours?|hrs?)\b\.?\s*[)\]]?/gi;

export const withoutLength = (name: string) =>
  name.replace(LENGTH, " ").replace(/\s+/g, " ").replace(/^[\s\-–—|,:]+|[\s\-–—|,:]+$/g, "") || name;

/** One entry per category and name once the length is taken out. Names that differ in any other way stay apart. */
export function groupByLength(services: Service[]) {
  const groups = new Map<string, { name: string; category: string; options: ReturnType<typeof option>[] }>();
  for (const s of services) {
    const name = withoutLength(s.name);
    const key = JSON.stringify([s.category, name]);
    const group = groups.get(key) ?? { name, category: s.category, options: [] };
    group.options.push(option(s));
    groups.set(key, group);
  }
  return Array.from(groups.values(), (g) => ({ ...g, options: g.options.sort((a, b) => a.minutes - b.minutes) }));
}

const trimmed = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s\-–—|,:]+|[\s\-–—|,:]+$/g, "");

/**
 * ZMKT-200: a service name without the studio's own name: the whole name, else its first word.
 * The first word stays when the category uses it too ("Brow Bar" keeps "Brow Lamination").
 * Kept as written when nothing would be left.
 */
export function withoutStudioName(name: string, category: string, studio: string) {
  const pattern = (words: string) =>
    new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:by|at)\\s+)?${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]?")}(?![\\p{L}\\p{N}'’])`, "giu");
  const first = studio.split(/\s+/)[0];
  let rest = name.replace(pattern(studio), " ");
  if (rest === name && !pattern(first).test(category)) rest = name.replace(pattern(first), " ");
  if (rest === name) return name;
  rest = trimmed(rest);
  return trimmed(rest.replace(LENGTH, " ")) ? rest : name;
}
