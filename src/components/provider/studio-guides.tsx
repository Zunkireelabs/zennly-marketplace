import Image from "next/image";
import Link from "next/link";
import { allPosts } from "@/lib/blog/posts";
import { studioBranches, type StudioBranch } from "@/lib/studio-branches";

/** A crawlable link from the studio page to each of its branch pages. */
export function StudioBranchLinks({ slug, name }: { slug: string; name: string }) {
  const branches = studioBranches[slug];
  if (!branches) return null;
  return (
    <section className="mx-auto max-w-7xl px-6 pt-16" aria-labelledby="branches-heading">
      <h2 id="branches-heading" className="text-2xl font-normal leading-[1.4] sm:text-[32px] sm:leading-[45px]">
        {name} branches
      </h2>
      <BranchCards slug={slug} name={name} branches={branches} />
    </section>
  );
}

/** Guides that mention this studio: a crawlable link from the studio page to each guide, and back. */
export function StudioGuides({ slug, name }: { slug: string; name: string }) {
  const posts = allPosts().filter((p) => p.studios.includes(slug));
  if (posts.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-6 pt-16" aria-labelledby="guides-heading">
      <h2 id="guides-heading" className="text-2xl font-normal leading-[1.4] sm:text-[32px] sm:leading-[45px]">
        Guides about {name}
      </h2>
      <GuideList posts={posts.slice(0, 6)} />
      {posts.length > 6 && (
        <details className="group mt-3">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center rounded-[var(--radius-full)] border border-border px-5 text-sm font-semibold group-open:hidden">
            See all {posts.length} guides
          </summary>
          <GuideList posts={posts.slice(6)} />
        </details>
      )}
    </section>
  );
}

function GuideList({ posts }: { posts: ReturnType<typeof allPosts> }) {
  return (
    <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {posts.map((p) => (
        <li key={p.slug}>
          <Link href={`/blogs/${p.slug}`} className="flex h-full min-h-16 items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-border bg-card px-5 py-3 text-[15px] leading-snug hover:bg-muted">
            {p.h1}
            <span aria-hidden className="text-muted-foreground">→</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function BranchCards({ slug, name, branches }: { slug: string; name: string; branches: StudioBranch[] }) {
  return (
    <ul className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
      {branches.map((b) => (
        <li key={b.slug}>
          <Link href={`/providers/${slug}/locations/${b.slug}`} className="group block">
            <span className="relative block aspect-[4/3] overflow-hidden rounded-[var(--radius-lg)] bg-muted">
              <Image src={b.image} alt="" fill sizes="(min-width: 1024px) 300px, 50vw" className="object-cover transition-transform duration-300 group-hover:scale-105" />
            </span>
            <span className="mt-3 block font-medium group-hover:underline">
              <span className="sr-only">{name} in </span>
              {b.name}
            </span>
            <span className="block text-sm text-muted-foreground">{b.city}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
