import { describe, expect, it } from "vitest";
import { articleHtml, esc, indexHtml, PRICE_BOXES } from "./html";
import { allPosts } from "./posts";

describe("blog html", () => {
  it("escapes text", () => {
    expect(esc(`<a href="x">&`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;");
  });

  it("price boxes match a real listed service, and those posts carry the checked badge", () => {
    const posts = allPosts();
    for (const [slug, cfg] of Object.entries(PRICE_BOXES)) {
      const html = articleHtml(posts.find((p) => p.slug === slug)!, posts); // throws if a service is missing
      expect(html.match(/class="zb-price"/g), slug).toHaveLength(cfg.items.length);
      expect(html.includes("Prices checked against"), slug).toBe(true);
    }
  });

  it("the index links every post", () => {
    const html = indexHtml(allPosts());
    for (const p of allPosts()) expect(html).toContain(`href="/blogs/${p.slug}"`);
  });

  it("every article has its heading, answer, FAQ, studio link and a cover photo", () => {
    for (const p of allPosts()) {
      const html = articleHtml(p, allPosts());
      expect(html, p.slug).toContain("<h1>");
      expect(html, p.slug).toContain("data-answer");
      expect(html, p.slug).toContain("Questions people ask");
      expect(html, p.slug).toContain("/providers/");
      expect(html, p.slug).toMatch(/zb-cover/);
    }
  });
});
