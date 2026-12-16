import { BlogPage } from "@/components/blog/blog-page";
import { indexHtml } from "@/lib/blog/html";
import { allPosts } from "@/lib/blog/posts";

const SITE = "https://zennly.io";
const TITLE = "Spa, Salon and Beauty Guides for Kathmandu | Zennly";
const DESCRIPTION = "Plain guides to spa, lash, brow, nail and massage prices and treatments in Kathmandu, with real prices from studios you can book on Zennly.";

export default function BlogsPage() {
  const posts = allPosts();
  const jsonLd = [
    { "@context": "https://schema.org", "@type": "CollectionPage", "@id": `${SITE}/blogs#page`, url: `${SITE}/blogs`, name: TITLE, description: DESCRIPTION, inLanguage: "en" },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Zennly", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE}/blogs` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      itemListElement: posts.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: `${SITE}/blogs/${p.slug}`, name: p.h1 })),
    },
  ];
  return <BlogPage path="/blogs" title={TITLE} description={DESCRIPTION} jsonLd={jsonLd} main={indexHtml(posts)} />;
}
