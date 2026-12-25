import { notFound } from "next/navigation";
import { GeneratedPage } from "@/components/marketing/generated-page";
import { businessPosts } from "@/lib/business-blog/posts";
import { articlePage } from "@/lib/business-blog/template";

export const dynamicParams = false;

export function generateStaticParams() {
  // Sami's case study has its own page file, in the case-study design.
  return businessPosts().filter((post) => post.slug !== "sami-s-brow-and-lashes-case-study").map((post) => ({ slug: post.slug }));
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = businessPosts().find((p) => p.slug === slug);
  if (!post) notFound();
  const { head, main } = articlePage(post);
  return <GeneratedPage head={head} main={main} tail="" footerInline />;
}
