import { describe, expect, it } from "vitest";
import { realProviders } from "../providers-real";
import { allPosts } from "./posts";

const posts = allPosts();
const slugs = new Set(posts.map((p) => p.slug));
const studioSlugs = new Set(realProviders.map((p) => p.slug));

describe("blog posts", () => {
  it("have unique slugs and the fields search and answer engines need", () => {
    expect(slugs.size).toBe(posts.length);
    for (const p of posts) {
      expect(p.title.length, p.slug).toBeLessThanOrEqual(62);
      expect(p.description.length, p.slug).toBeGreaterThanOrEqual(120);
      expect(p.description.length, p.slug).toBeLessThanOrEqual(160);
      expect(p.answer.length, p.slug).toBeGreaterThan(60);
      expect(p.faq.length, p.slug).toBeGreaterThanOrEqual(3);
    }
  });

  it("only link to posts and studios that exist", () => {
    for (const p of posts) {
      for (const r of p.related) expect(slugs.has(r), `${p.slug} -> ${r}`).toBe(true);
      for (const s of p.studios) expect(studioSlugs.has(s), `${p.slug} -> ${s}`).toBe(true);
    }
  });

  it("never mention a competitor or claim a ranking", () => {
    for (const p of posts) expect(JSON.stringify(p), p.slug).not.toMatch(/fresha|booksy|zenoti|vagaro|#1/i);
  });
});

describe("blog index", () => {
  it("lists every file in src/content/blog (run `npm run generate:blog` after adding one)", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { render } = await import("../../../scripts/generate-blog-index.mjs");
    const dir = new URL("../../content/blog/", import.meta.url);
    const want = render(readdirSync(dir));
    const have = readFileSync(new URL("./posts.generated.ts", import.meta.url), "utf8");
    expect(have).toBe(want);
  });
});
