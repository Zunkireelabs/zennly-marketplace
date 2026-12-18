import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Provider } from "./providers";
import { realProviders } from "./providers-real";
import { areaPages } from "./areas";
import { studioBranches } from "./studio-branches";

const rows = readFileSync("docs/ai-visibility-prompts.md", "utf8")
  .split("\n")
  .map((l) => l.match(/^\| (.+?) \| (\/\S*) \|$/))
  .filter((m): m is RegExpMatchArray => !!m)
  .map((m) => ({ prompt: m[1], url: m[2] }));
const areas = new Set(areaPages(realProviders as Provider[]).map((p) => `/areas/${p.area.slug}${p.kind ? `/${p.kind.slug}` : ""}`));
const branches = new Set(Object.entries(studioBranches).flatMap(([s, bs]) => bs.map((b) => `/providers/${s}/locations/${b.slug}`)));
const providerPages = new Set(realProviders.map((p) => `/providers/${p.slug}`));
const fixed = new Set(["/", "/about-us", "/businesses/about", "/businesses/demo", "/terms", "/refer", "/businesses/compare/spa-salon-software-nepal", "/businesses/compare/gym-software-nepal"]);

const resolves = (u: string) =>
  fixed.has(u) || providerPages.has(u) || areas.has(u) || branches.has(u) ||
  (/^\/businesses\/(solutions|features)\/[\w-]+$/.test(u) && existsSync(`src/app/(marketing-light-nav)${u}/page.tsx`)) ||
  (/^\/blogs\/[\w-]+$/.test(u) && existsSync(`src/content/blog/${u.slice(7)}.json`)) ||
  (/^\/businesses\/blog\/[\w-]+$/.test(u) && existsSync(`src/content/business-blog/${u.slice(17)}.json`));

describe("ai-visibility-prompts.md", () => {
  it("has no prompt pointing at a page that does not exist", () => {
    expect(rows.length).toBeGreaterThan(100);
    expect(rows.filter((r) => !resolves(r.url)).map((r) => `${r.prompt} -> ${r.url}`)).toEqual([]);
  });
  it("lists no prompt and page pair twice", () => {
    const seen = rows.map((r) => `${r.prompt.toLowerCase()} ${r.url}`);
    expect(seen.filter((p, i) => seen.indexOf(p) !== i)).toEqual([]);
  });
});
