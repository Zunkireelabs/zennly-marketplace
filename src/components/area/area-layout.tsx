import Link from "next/link";
import { SiteNav } from "@/components/layout/site-nav";
import { Footer } from "@/components/layout/footer";

export type Crumb = { name: string; path: string };
export type Faq = { q: string; a: string };

/** Shared page for /areas/<area> and /areas/<area>/<service>: answer first, then the list, FAQ and links. */
export function AreaLayout({ h1, answer, facts, crumbs, faq, jsonLd, links, children }: {
  h1: string;
  answer: string;
  /** Short scannable facts shown under the answer, e.g. "2 studios". */
  facts?: string[];
  crumbs: Crumb[];
  faq: Faq[];
  jsonLd: object[];
  links: { label: string; href: string }[];
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col bg-background">
      {jsonLd.map((block, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(block).replace(/</g, "\\u003c") }} />
      ))}
      <SiteNav variant="solid" />
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-16 pt-6">
        <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
          <ol className="flex flex-wrap gap-x-2">
            {crumbs.map((c, i) => (
              <li key={c.path}>
                {i > 0 && <span aria-hidden>› </span>}
                {i < crumbs.length - 1 ? <Link href={c.path} className="hover:underline">{c.name}</Link> : <span aria-current="page" className="text-foreground">{c.name}</span>}
              </li>
            ))}
          </ol>
        </nav>
        <h1 className="mt-4 text-3xl leading-tight sm:text-4xl">{h1}</h1>
        <p data-answer className="mt-4 max-w-3xl leading-relaxed text-foreground/80">{answer}</p>
        {facts && facts.length > 0 && (
          <ul className="mt-5 flex flex-wrap gap-2">
            {facts.map((f) => (
              <li key={f} className="rounded-[var(--radius-full)] bg-muted px-3.5 py-1.5 text-sm font-medium text-foreground/80">{f}</li>
            ))}
          </ul>
        )}
        {children}
        <h2 className="mt-14 text-2xl">Questions</h2>
        <div className="mt-4 flex flex-col gap-3">
          {faq.map((f) => (
            <details key={f.q} className="group rounded-[var(--radius-lg)] border border-border bg-card p-5 transition-colors open:bg-muted/40">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {f.q}
                <span aria-hidden className="text-muted-foreground transition-transform duration-150 group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
        <h2 className="mt-14 text-2xl">Nearby and related</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="inline-flex min-h-11 items-center rounded-[var(--radius-full)] border border-border px-4 text-sm font-medium hover:bg-muted">{l.label}</Link>
            </li>
          ))}
        </ul>
      </main>
      <Footer />
    </div>
  );
}

export function jsonLdGraph(origin: string, page: { type: string; path: string; name: string; description: string }, crumbs: Crumb[], faq: Faq[], items: { name: string; path: string }[]) {
  return [
    {
      "@context": "https://schema.org",
      "@graph": [
        { "@type": page.type, "@id": `${origin}${page.path}`, url: `${origin}${page.path}`, name: page.name, description: page.description, inLanguage: "en-NP" },
        { "@type": "ItemList", itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, url: `${origin}${it.path}` })) },
        { "@type": "BreadcrumbList", itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: `${origin}${c.path}` })) },
        { "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
      ],
    },
  ];
}
