import { GeneratedPage } from "@/components/marketing/generated-page";
import { businessPosts } from "@/lib/business-blog/posts";
import { indexPage } from "@/lib/business-blog/template";

export default function Page() {
  const { head, main } = indexPage(businessPosts());
  return <GeneratedPage head={head} main={main} tail="" footerInline />;
}
