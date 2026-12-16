import type { PageHeadProps } from "@/components/marketing/page-head";
import { MARKETING_SITE as site, marketingUrl } from "@/lib/marketing/site";
import { FOOTER_HTML } from "./footer";
import images from "./images.json";
import { INDEX_SHELL } from "./index-shell";
import type { Post } from "./posts";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function img(src: string, alt: string, cls: string, loading: "eager" | "lazy") {
  const known = (images as Record<string, { src: string; srcset: string; width: number; height: number }>)[src];
  const size = known ? ` width="${known.width}" height="${known.height}" srcset="${known.srcset}" sizes="100vw"` : "";
  return `<img src="${esc(known?.src ?? src)}" alt="${esc(alt)}" loading="${loading}" decoding="async" class="${cls}"${size}>`;
}

const readableDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

const absolute = (p: string) => (p.startsWith("https://") ? p : `https://zennly.io${p}`);
const crumbs = (items: [string, string][]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: marketingUrl(path) })),
});

export function articlePage(p: Post): { head: PageHeadProps; main: string } {
  const path = `/blog/${p.slug}`;
  const url = marketingUrl(path);
  const orgId = "https://zennly.io/#organization";
  const jsonLd: object[] = [crumbs([["Home", ""], ["Blog", "/blog"], [p.h1, path]])];
  if (p.faq.length)
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: p.faq.map((f) => ({ "@type": "Question", name: f.question, acceptedAnswer: { "@type": "Answer", text: f.answer } })),
    });
  jsonLd.push({
    "@context": "https://schema.org",
    "@type": "Article",
    headline: p.h1,
    description: p.description,
    datePublished: p.published,
    dateModified: p.updated,
    image: absolute(p.image),
    articleSection: p.category,
    abstract: p.subtitle,
    isPartOf: { "@type": "Blog", name: "Zennly Blog", url: marketingUrl("/blog") },
    speakable: { "@type": "SpeakableSpecification", cssSelector: [".article-hero__h1", ".article-hero__subtitle", ".article-body > p:first-child"] },
    copyrightHolder: { "@id": orgId },
    inLanguage: "en",
    author: { "@type": "Organization", "@id": orgId, name: site.name, url: marketingUrl("/about") },
    publisher: { "@type": "Organization", "@id": orgId, name: site.name, url: marketingUrl(""), logo: { "@type": "ImageObject", url: marketingUrl("/assets/images/logo.png") } },
    about: { "@id": "https://zennly.io/#software" },
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
  });

  const main = `<main>
  <section class="section" style="padding-top:calc(var(--v2-nav-h) + var(--v2-nav-inset) + var(--space-xl));">
    <div class="article-layout">
      <div class="reveal">
        <div class="article-hero" style="padding:0 0 var(--space-lg); text-align:left; max-width:none;">
          <p class="article-breadcrumb"><a href="/businesses/blog">Blog</a><span>/</span><a href="/businesses/blog#${p.categoryAnchor}">${esc(p.category)}</a></p>
          <h1 class="article-hero__h1">${esc(p.h1)}</h1>
          <p class="article-hero__subtitle">${esc(p.subtitle)}</p>
          <p class="article-hero__meta"><span>${esc(p.readTime)}</span> <span class="article-hero__meta-divider"></span> <span>Published <time datetime="${p.published}">${readableDate(p.published)}</time></span> <span class="article-hero__meta-dot">&middot;</span> <span>Updated <time datetime="${p.updated}">${readableDate(p.updated)}</time></span></p>
        </div>
        <figure class="article-cover" style="max-width:none; padding:0; margin:0 0 var(--space-lg);">
          ${img(p.image, p.imageAlt, "article-cover__img", "eager")}
        </figure>
      <div class="article-body">

${p.body}

      ${p.faq.length ? `<h2>Common questions</h2>${p.faq.map((f) => `\n      <h3>${esc(f.question)}</h3>\n      <p>${esc(f.answer)}</p>`).join("")}` : ""}
      ${p.related.length ? `<h2>Related reading</h2>\n      <ul>${p.related.map((r) => `<li><a href="${esc(r.url)}">${esc(r.label)}</a></li>`).join("\n")}</ul>` : ""}
      </div>
      </div>

      <aside class="article-sidebar reveal">
        <div class="article-sidebar-card">
          <a href="#try-free" class="article-sidebar-cta" data-trial-open>
            <h3 class="article-sidebar-cta__h3">${esc(p.sidebarCta.heading)}</h3>
            <p class="article-sidebar-cta__body">${esc(p.sidebarCta.text)}</p>
            <span class="bottom-cta__banner-btn">Try a free demo &#8599;</span>
          </a>
          <div>
            <p class="article-share__label">Share this article</p>
            <div class="article-share__icons">
              <a class="article-share__icon" href="https://twitter.com/intent/tweet?url=${url}" target="_blank" rel="noopener" aria-label="Share on X">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.9 2H22l-7.6 8.7L23 22h-6.9l-5.4-6.8L4.5 22H1.4l8.1-9.3L1 2h7l4.9 6.2L18.9 2Zm-1.2 18h1.9L6.4 4H4.4l13.3 16Z"/></svg>
              </a>
              <a class="article-share__icon" href="https://www.linkedin.com/sharing/share-offsite/?url=${url}" target="_blank" rel="noopener" aria-label="Share on LinkedIn">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9h4v12H3V9Zm7 0h3.8v1.7h.1c.5-.95 1.85-1.95 3.8-1.95 4.05 0 4.8 2.65 4.8 6.1V21h-4v-5.55c0-1.3-.02-3-1.85-3-1.85 0-2.1 1.4-2.1 2.9V21h-4V9Z"/></svg>
              </a>
            </div>
          </div>
        </div>
      </aside>
    </div>
  </section>

  <section class="blog-kr">
    <div class="blog-kr__inner reveal">
      <div>
        <h2 class="blog-kr__h2">Keep reading</h2>
        <p class="blog-kr__sub">More guides for running a service business in Nepal.</p>
        <a href="/businesses/blog" class="blog-kr__btn">View all posts</a>
      </div>
      <div class="blog-kr__grid">${p.keepReading
        .map(
          (k, i) => `
        <a href="${esc(k.url)}" class="blog-kr__card ${i === 0 ? "blog-kr__feature" : "blog-kr__card--sm"}">
          <div class="blog-kr__img-wrap blog2-tone--${k.tone}">
            ${img(k.image, "", "blog-kr__img", "lazy")}
            <p class="blog-kr__tag-pill">${esc(k.tag)}</p>
          </div>
          <div class="blog-kr__body">
            <h3 class="blog-kr__title">${esc(k.title)}</h3>
            <p class="blog-kr__meta">${esc(k.readTime)}</p>
          </div>
        </a>`,
        )
        .join("")}
      </div>
    </div>
  </section>

  <section class="bottom-cta" id="demo">
    <div class="bottom-cta__card bottom-cta__card--banner reveal">
      <h2 class="bottom-cta__h2">${esc(p.bottomCta.heading)}</h2>
      <p class="bottom-cta__sub">${esc(p.bottomCta.text)}</p>
      <a href="#try-free" class="bottom-cta__banner-btn" data-trial-open>Try a free demo &#8599;</a>
    </div>
  </section>

  ${FOOTER_HTML}
</main>`;

  return {
    head: {
      title: p.title,
      description: p.description,
      path,
      ogType: "article",
      article: { datePublished: p.published, dateModified: p.updated, category: p.category },
      jsonLd,
    },
    main,
  };
}

export function indexPage(posts: Post[]): { head: PageHeadProps; main: string } {
  const card = (p: Post, i: number, featured: boolean) => {
    const c = featured ? "blog2-fcard" : "blog2-card";
    return `
        <a href="/businesses/blog/${p.slug}" class="${c}"${featured ? "" : ` data-title="${esc(p.h1.toLowerCase())}" data-tag="${esc(p.category)}" data-idx="${i}"`}>
          <div class="${c}__media blog2-tone--${(i + (featured ? 0 : 2)) % 6}">
            <span class="${c}__tag">${esc(p.category)}</span>
            <div class="${c}__img-wrap">
              ${img(p.cardImage ?? p.image, "", `${c}__img`, featured ? "eager" : "lazy")}
            </div>
          </div>
          <div class="${c}__body">
            <p class="${c}__meta">${readableDate(p.published)} &middot; ${esc(p.readTime)}</p>
            <h3 class="${c}__title">${esc(p.h1)}</h3>
            <p class="${c}__excerpt">${esc(p.excerpt)}</p>
            <span class="${featured ? "blog2-fcard__btn" : "blog2-card__link"}">Read more &rarr;</span>
          </div>
        </a>`;
  };
  const tags = [...new Set(posts.map((p) => p.category))].sort();
  const fill: Record<string, string> = {
    "%FEATURED%": posts.slice(0, 2).map((p, i) => card(p, i, true)).join(""),
    "%OPTIONS%": tags.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join(""),
    "%CARDS%": posts.slice(2).map((p, i) => card(p, i, false)).join(""),
  };
  return {
    head: {
      title: "Zennly Blog — Guides for Multi-Branch Spas & Salons",
      description: "Guides on running multi-branch spas, salons and service businesses — booking, staff scheduling, payments and daily reconciliation.",
      path: "/blog",
      jsonLd: [
        crumbs([["Home", ""], ["Blog", "/blog"]]),
        {
          "@context": "https://schema.org",
          "@type": "Blog",
          "@id": `${marketingUrl("/blog")}#blog`,
          name: "Zennly Blog",
          url: marketingUrl("/blog"),
          description: "Guides for spas, salons, gyms, clinics and other appointment-based businesses in Nepal on booking, staff, payroll, discounts and running more than one branch.",
          inLanguage: "en",
          publisher: { "@id": "https://zennly.io/#organization" },
          blogPost: posts.map((p) => ({ "@type": "BlogPosting", headline: p.h1, url: marketingUrl(`/blog/${p.slug}`) })),
        },
      ],
    },
    main: INDEX_SHELL.replace(/%FEATURED%|%OPTIONS%|%CARDS%/g, (token) => fill[token]),
  };
}
