import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import type { MetadataRoute } from "next";
import { getCollectionSlugs } from "@/lib/collections";
import { getProviders } from "@/lib/providers-data";
import { allPosts } from "@/lib/blog/posts";
import { businessPosts } from "@/lib/business-blog/posts";
import { studioBranches } from "@/lib/studio-branches";
import { areaPages } from "@/lib/areas";
import { getProvidersWithLiveServices } from "@/lib/areas-data";

// Production origin for every <loc> — sitemaps are read by crawlers against the canonical
// domain, never against whatever host served the request, so this does not fall back to
// request.nextUrl.origin the way the auth routes do.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://zennly.io";

/**
 * Walks the mirrored web-zenly output (public/businesses/) for every `index.html` it contains,
 * rather than hardcoding the marketing URL list — a new web-zenly page picked up by
 * `scripts/sync-businesses-site.mjs` appears here automatically, with no edit to this file.
 * `404.html` isn't named `index.html` so it's excluded by construction.
 *
 * No trailing slash on any entry: Next defaults to trailingSlash:false, so `/businesses/pricing/`
 * 308s to `/businesses/pricing` before it ever reaches a page — a sitemap <loc> that 308s
 * instead of serving 200 directly violates Google's canonical-URL guidance (see
 * scripts/sync-businesses-site.mjs's stripTrailingSlash for the matching fix on canonical/og:url).
 */
function listBusinessesUrls(): string[] {
  const root = path.join(process.cwd(), "public", "businesses");
  if (!existsSync(root)) return [];

  const urls: string[] = [];
  function walk(dir: string, relativeUrl: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, `${relativeUrl}/${entry.name}`);
      } else if (entry.name === "index.html") {
        urls.push(relativeUrl === "" ? "/businesses" : `/businesses${relativeUrl}`);
      }
    }
  }
  walk(root, "");
  return urls;
}

// Studios come from the database. Built once at build time (no database) the sitemap shipped without
// a single studio URL and, 2026-12-15, still served none live. Read on every request so it always
// matches the database; crawlers fetch it rarely.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [collectionSlugs, providers] = await Promise.all([getCollectionSlugs(), getProviders().catch(() => [])]);

  const marketplaceEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/search`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/about-us`, changeFrequency: "yearly", priority: 0.5 },
    { url: `${SITE_URL}/blogs`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/refer`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_URL}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    ...collectionSlugs.map((slug) => ({
      url: `${SITE_URL}/collections/${slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...allPosts().map((post) => ({
      url: `${SITE_URL}/blogs/${post.slug}`,
      lastModified: post.updated ?? post.published,
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    ...areaPages(await getProvidersWithLiveServices().catch(() => providers)).map(({ area, kind }) => ({
      url: `${SITE_URL}/areas/${area.slug}${kind ? `/${kind.slug}` : ""}`,
      changeFrequency: "weekly" as const,
      priority: kind ? 0.7 : 0.8,
    })),
    ...providers.flatMap((provider) =>
      (studioBranches[provider.slug] ?? []).map((branch) => ({
        url: `${SITE_URL}/providers/${provider.slug}/locations/${branch.slug}`,
        changeFrequency: "monthly" as const,
        priority: 0.7,
      })),
    ),
    ...providers.map((provider) => ({
      url: `${SITE_URL}/providers/${provider.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];

  const businessesEntries: MetadataRoute.Sitemap = listBusinessesUrls().map((urlPath) => ({
    url: `${SITE_URL}${urlPath}`,
    changeFrequency: "monthly" as const,
    priority: urlPath === "/businesses" ? 0.9 : 0.5,
  }));

  // Business blogs are JSON files and the case-study list is a Next page, so they have no index.html for the walk above to find.
  const businessBlogEntries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/businesses/blog`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE_URL}/businesses/case-studies`, changeFrequency: "monthly", priority: 0.5 },
    ...businessPosts().map((post) => ({
      url: `${SITE_URL}/businesses/blog/${post.slug}`,
      lastModified: post.updated,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
  ];

  return [...marketplaceEntries, ...businessesEntries, ...businessBlogEntries];
}
