import { notFound } from "next/navigation";
import { BlogPage } from "@/components/blog/blog-page";
import { articleHtml } from "@/lib/blog/html";
import { allPosts, getPost } from "@/lib/blog/posts";

const SITE = "https://zennly.io";

// Posts are files in the repo, so every page is built once; a new post is a deploy.
export function generateStaticParams() {
  return allPosts().map((p) => ({ slug: p.slug }));
}

export default async function BlogPostPage({ params }: PageProps<"/blogs/[slug]">) {
  const { slug } = await params;
  const post = getPost(slug);
  if (!post) notFound();
  const url = `${SITE}/blogs/${post.slug}`;
  const updated = post.updated ?? post.published;
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BlogPosting",
      "@id": `${url}#article`,
      mainEntityOfPage: url,
      headline: post.h1,
      description: post.description,
      datePublished: post.published,
      dateModified: updated,
      inLanguage: "en",
      keywords: post.keyword,
      // Where the guide applies, so a search or an AI answer can place it in Kathmandu.
      contentLocation: { "@type": "Place", name: "Kathmandu, Nepal" },
      // The block quoted as the answer.
      speakable: { "@type": "SpeakableSpecification", cssSelector: ["[data-answer]", "h1"] },
      ...(post.sources.length ? { citation: post.sources.map((s) => s.url) } : {}),
      author: { "@type": "Organization", name: "Zennly", url: SITE },
      publisher: { "@type": "Organization", name: "Zennly", url: SITE },
      image: `${SITE}/businesses/assets/images/og-default.jpg`,
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      mainEntity: post.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Zennly", item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE}/blogs` },
        { "@type": "ListItem", position: 3, name: post.h1, item: url },
      ],
    },
  ];
  return (
    <BlogPage
      path={`/blogs/${post.slug}`}
      title={`${post.title} | Zennly`}
      description={post.description}
      ogType="article"
      published={post.published}
      updated={updated}
      jsonLd={jsonLd}
      main={articleHtml(post, allPosts())}
    />
  );
}
