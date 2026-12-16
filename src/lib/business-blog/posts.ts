import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import order from "./order.json";

// One blog = one JSON file in src/content/business-blog/. The file name is the URL.
const text = z.string().trim().min(1);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const link = z.string().regex(/^(\/(?!\/)|https:\/\/|#)/);
const image = z.string().regex(/^(\/(?!\/)|https:\/\/)[^"<>\s]+$/);
const cta = z.strictObject({ heading: text, text });

// The body is content only: no scripts, no styling, so a post cannot change the site's design.
const TAGS = new Set(["p", "h2", "h3", "ul", "ol", "li", "a", "strong", "em", "br", "blockquote"]);
const body = text.superRefine((html, ctx) => {
  for (const [tag, name, attrs] of html.matchAll(/<\/?([a-zA-Z!][^\s>/]*)([^>]*)>/g)) {
    if (!TAGS.has(name.toLowerCase())) ctx.addIssue({ code: "custom", message: `tag not allowed: ${tag}` });
    const rest = attrs.replace(/\s(href|target|rel)="(?!\s*javascript:)[^"]*"|\sdata-trial-open(="")?|\s*\/$/gi, "");
    if (rest.trim()) ctx.addIssue({ code: "custom", message: `attribute not allowed: ${tag}` });
  }
});

export const postSchema = z.strictObject({
  title: text,
  h1: text,
  description: text,
  published: date,
  updated: date,
  category: text,
  categoryAnchor: z.string().regex(/^[a-z0-9-]+$/),
  readTime: text,
  subtitle: text,
  excerpt: text,
  image,
  imageAlt: text,
  cardImage: image.optional(),
  sidebarCta: cta,
  bottomCta: cta,
  body,
  faq: z.array(z.strictObject({ question: text, answer: text })),
  related: z.array(z.strictObject({ url: link, label: text })),
  keepReading: z
    .array(z.strictObject({ url: link, image, tag: text, title: text, readTime: text, tone: z.number().int() }))
    .default([]),
});

export type Post = z.infer<typeof postSchema> & { slug: string };

export const POSTS_DIR = path.join(process.cwd(), "src", "content", "business-blog");

let cache: Post[] | undefined;

/** All valid posts in display order: new files first (newest first), then the curated order. */
export function businessPosts(): Post[] {
  if (cache && process.env.NODE_ENV === "production") return cache;
  const posts: Post[] = [];
  for (const file of readdirSync(POSTS_DIR)) {
    if (!file.endsWith(".json")) continue;
    // A bad file is left off the site instead of taking the site down; posts.test.ts fails and names it.
    try {
      const data = postSchema.parse(JSON.parse(readFileSync(path.join(POSTS_DIR, file), "utf8")));
      posts.push({ ...data, slug: file.slice(0, -5) });
    } catch (error) {
      console.error(`business blog ${file} is invalid and was skipped:`, error);
    }
  }
  const rank = (p: Post) => (order as string[]).indexOf(p.slug);
  cache = posts.sort((a, b) => rank(a) - rank(b) || b.published.localeCompare(a.published));
  return cache;
}
