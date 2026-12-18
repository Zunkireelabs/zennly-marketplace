import type { BlogPost } from "./types";
import { GENERATED_POSTS } from "./posts.generated";

// Posts are JSON files in src/content/blog. Add a file; scripts/generate-blog-index.mjs (prebuild) lists it in posts.generated.ts.
const POSTS: BlogPost[] = GENERATED_POSTS;

export function allPosts(): BlogPost[] {
  return [...POSTS].sort((a, b) => b.published.localeCompare(a.published) || a.slug.localeCompare(b.slug));
}

export function getPost(slug: string): BlogPost | undefined {
  return POSTS.find((p) => p.slug === slug);
}
