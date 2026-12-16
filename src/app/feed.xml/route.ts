import { businessPosts } from "@/lib/business-blog/posts";
import { marketingUrl } from "@/lib/marketing/site";

export const dynamic = "force-static";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function GET() {
  const posts = businessPosts();
  const newest = posts.map((p) => p.updated).sort().at(-1);
  const entries = posts
    .map((p) => {
      const url = marketingUrl(`/blog/${p.slug}`);
      return `  <entry>
    <title>${esc(p.h1)}</title>
    <link href="${url}" />
    <id>${url}</id>
    <published>${p.published}T00:00:00Z</published>
    <updated>${p.updated}T00:00:00Z</updated>
    <summary>${esc(p.description)}</summary>
    <category term="${esc(p.category)}" />
  </entry>`;
    })
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Zennly Blog</title>
  <subtitle>Guides for spas, salons, gyms and clinics on booking, staff, payroll and running more than one branch.</subtitle>
  <link href="https://zennly.io/feed.xml" rel="self" />
  <link href="${marketingUrl("/blog")}" />
  <id>${marketingUrl("/blog")}</id>
  <updated>${newest}T00:00:00Z</updated>
  <author><name>Zennly</name><uri>${marketingUrl("/about")}</uri></author>
${entries}
</feed>
`;
  return new Response(xml, { headers: { "content-type": "application/atom+xml; charset=utf-8" } });
}
