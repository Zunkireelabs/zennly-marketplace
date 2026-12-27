import { GeneratedPage } from "@/components/marketing/generated-page";
import { SAMIS_STORY_HTML } from "@/components/marketing/pages/samis-story-html";
import { businessPosts } from "@/lib/business-blog/posts";
import { articlePage } from "@/lib/business-blog/template";

// Same address as the blog post, in the case-study design. The post's JSON still feeds the blog list and the head tags;
// its `body` is not shown, so change the words in samis-story-html.ts.
export default function Page() {
  const post = businessPosts().find((p) => p.slug === "sami-s-brow-and-lashes-case-study")!;
  return <GeneratedPage head={articlePage(post).head} main={SAMIS_STORY_HTML} tail="" />;
}
