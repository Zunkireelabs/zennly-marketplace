import "server-only";
import { collectionSeeds } from "./collections-seed";
import { prisma } from "./prisma";
import type { Provider } from "./providers";
import { getProviders } from "./providers-data";

/**
 * Collections for the homepage tiles and /collections/[slug]. A collection is a titled, ordered
 * list of providers plus editorial copy (docs/PRODUCT_CONTEXT.md §3). Rows live in the
 * `collections` and `collection_providers` tables; provider data always comes from
 * providers-data.ts. Until DATABASE_URL is set, falls back to collections-seed.ts. A collection
 * with no studio that getProviders() returns does not exist: no tile, no slug, no page.
 */

/** What the homepage tile needs. */
export type CollectionTile = {
  slug: string;
  label: string;
  title: string;
  description: string;
  tone: string;
  image: string;
  imageAlt: string;
};

export type Collection = CollectionTile & {
  intro: string;
  /** In editorial order. */
  providers: Provider[];
};

type Row = CollectionTile & { intro: string; memberSlugs: string[] };

async function loadRows(): Promise<Row[]> {
  if (!prisma) return collectionSeeds.map((c) => ({ ...c, memberSlugs: c.providers }));
  const rows = await prisma.collection.findMany({
    orderBy: { sortOrder: "asc" },
    include: { providers: { orderBy: { position: "asc" }, select: { providerSlug: true } } },
  });
  return rows.map((c) => ({
    slug: c.slug,
    label: c.label,
    title: c.title,
    description: c.description,
    tone: c.tone,
    image: c.image,
    imageAlt: c.imageAlt,
    intro: c.intro,
    memberSlugs: c.providers.map((p) => p.providerSlug),
  }));
}

async function loadCollections(): Promise<Collection[]> {
  const [rows, providers] = await Promise.all([loadRows(), getProviders()]);
  const bySlug = new Map(providers.map((p) => [p.slug, p]));
  return rows.flatMap(({ memberSlugs, ...rest }) => {
    const members = memberSlugs.flatMap((s) => bySlug.get(s) ?? []);
    return members.length ? [{ ...rest, providers: members }] : [];
  });
}

export async function getCollectionTiles(): Promise<CollectionTile[]> {
  return (await loadCollections()).map((c) => ({
    slug: c.slug,
    label: c.label,
    title: c.title,
    description: c.description,
    tone: c.tone,
    image: c.image,
    imageAlt: c.imageAlt,
  }));
}

export async function getCollectionSlugs(): Promise<string[]> {
  return (await loadCollections()).map((c) => c.slug);
}

export async function getCollection(slug: string): Promise<Collection | undefined> {
  return (await loadCollections()).find((c) => c.slug === slug);
}
