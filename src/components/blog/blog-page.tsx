import { Outfit, Space_Mono } from "next/font/google";
import { Footer } from "@/components/layout/footer";
import { BlogNav } from "./blog-chrome";

const outfit = Outfit({ subsets: ["latin"] });
const mono = Space_Mono({ subsets: ["latin"], weight: "400", variable: "--zb-mono" });

const SITE = "https://zennly.io";

/** Head tags and JSON-LD for a /blogs page. Written in the page (React hoists title/meta/link into <head>), as PageHead does for /businesses. */
export function BlogPage({
  path,
  title,
  description,
  ogType = "website",
  published,
  updated,
  jsonLd,
  main,
}: {
  path: string;
  title: string;
  description: string;
  ogType?: "website" | "article";
  published?: string;
  updated?: string;
  jsonLd: object[];
  main: string;
}) {
  const url = `${SITE}${path}`;
  const image = `${SITE}/businesses/assets/images/og-default.jpg`;
  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={url} />
      <link rel="alternate" hrefLang="en" href={url} />
      <link rel="alternate" hrefLang="en-NP" href={url} />
      <meta property="og:type" content={ogType} />
      <meta property="og:site_name" content="Zennly" />
      <meta property="og:locale" content="en_NP" />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={url} />
      <meta property="og:image" content={image} />
      {published ? <meta property="article:published_time" content={published} /> : null}
      {updated ? <meta property="article:modified_time" content={updated} /> : null}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={image} />
      {jsonLd.map((block, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(block).replace(/</g, "\\u003c") }} />
      ))}
      <div className={`${outfit.className} ${mono.variable}`}>
      <BlogNav />
      <div style={{ display: "contents" }} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: main }} />
      <Footer />
      </div>
    </>
  );
}
