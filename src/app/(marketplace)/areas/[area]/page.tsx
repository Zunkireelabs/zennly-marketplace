import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AreaLayout, jsonLdGraph, type Faq } from "@/components/area/area-layout";
import { areas, branchesIn, getArea, npr, priceSpread, serviceKinds, servicesOfKind, studiosIn } from "@/lib/areas";
import { getProvidersWithLiveServices } from "@/lib/areas-data";
import { NO_SERVICES } from "@/lib/booking/availability";

// Studios come from the database; regenerate at most every 5 minutes.
export const revalidate = 300;

type Props = { params: Promise<{ area: string }> };

async function load(params: Props["params"]) {
  const area = getArea((await params).area);
  if (!area) notFound();
  const studios = studiosIn(area, await getProvidersWithLiveServices());
  if (studios.length === 0) notFound();
  const kinds = serviceKinds.filter((k) => servicesOfKind(k, studios).length > 0);
  return { area, studios, kinds };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { area, studios, kinds } = await load(params);
  const title = `Spas and salons in ${area.name}: book online | Zennly`;
  const description = `Compare and book ${studios.length === 1 ? "a spa" : `${studios.length} spas and salons`} in ${area.name}${kinds.length ? `: ${kinds.slice(0, 4).map((k) => k.plural).join(", ")}` : ""}. Prices in NPR, book online, pay at the studio.`.slice(0, 160);
  const path = `/areas/${area.slug}`;
  return { title, description, alternates: { canonical: path }, openGraph: { type: "website", url: path, title, description, images: [{ url: "/businesses/assets/images/og-default.jpg", width: 1200, height: 630 }] } };
}

export default async function AreaPage({ params }: Props) {
  const { area, studios, kinds } = await load(params);
  const origin = process.env.NEXT_PUBLIC_SITE_URL || "https://zennly.io";
  const outlets = branchesIn(area, studios);
  const path = `/areas/${area.slug}`;
  const names = studios.map((s) => s.name).join(" and ");
  const answer = `${area.intro} You can book ${names} here on Zennly${kinds.length ? `, for ${kinds.slice(0, 4).map((k) => k.plural).join(", ")}` : ""}. Prices are in NPR and shown before you confirm.`;
  const faq: Faq[] = [
    { q: `Which spas and salons can I book in ${area.name}?`, a: `On Zennly you can book ${names} in ${area.name}.` },
    ...(outlets.length ? [{ q: `Where in ${area.name} are the outlets?`, a: outlets.map(({ provider, branch }) => `${provider.name} ${branch.name}, ${branch.city}`).join(". ") + ". Each outlet's page has its address, phone and opening hours." }] : []),
    ...kinds.slice(0, 3).map((k) => {
      const list = servicesOfKind(k, studios);
      return { q: `How much does ${k.label.toLowerCase()} cost in ${area.name}?`, a: `${k.label} on Zennly in ${area.name} costs ${priceSpread(list.map((s) => s.price))}, from ${npr(list[0].price)} at ${list[0].studio.name}. The booking page shows the current price.` };
    }),
    { q: `Is there a spa or beauty salon near ${area.name}?`, a: `Yes. On Zennly you can book ${names} in ${area.name}.` },
    { q: `Can I book a spa or salon in ${area.name} online?`, a: "Yes. Open a studio on Zennly, choose a service, pick a day and time, and confirm. You pay at the studio." },
    { q: "How do I book?", a: "Open a studio on Zennly, choose a service, pick a day and time, and confirm. You can pay at the studio." },
  ];
  const crumbs = [{ name: "Zennly", path: "/" }, { name: area.name, path }];
  return (
    <AreaLayout
      h1={`Spas and salons in ${area.name}`}
      answer={answer}
      facts={[`${studios.length} ${studios.length === 1 ? "studio" : "studios"}`, ...(outlets.length ? [`${outlets.length} ${outlets.length === 1 ? "outlet" : "outlets"}`] : []), ...(kinds.length ? [`${kinds.length} treatments`] : []), "Pay at the studio"]}
      crumbs={crumbs}
      faq={faq}
      jsonLd={jsonLdGraph(origin, { type: "CollectionPage", path, name: `Spas and salons in ${area.name}`, description: answer }, crumbs, faq, studios.map((s) => ({ name: s.name, path: `/providers/${s.slug}` })))}
      links={[
        ...areas.filter((a) => a.slug !== area.slug).map((a) => ({ label: `Spas in ${a.name}`, href: `/areas/${a.slug}` })),
      ]}
    >
      {kinds.length > 0 && (
        <section aria-labelledby="by-treatment">
          <h2 id="by-treatment" className="mt-10 text-2xl">Browse by treatment</h2>
          <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {kinds.map((k) => {
              const list = servicesOfKind(k, studios);
              return (
                <li key={k.slug}>
                  <Link href={`${path}/${k.slug}`} className="group block h-full rounded-[var(--radius-lg)] border border-border bg-card p-4 transition-all hover:border-foreground/30 hover:shadow-sm">
                    <span className="block font-semibold">{k.label}</span>
                    <span className="mt-1 block text-sm text-muted-foreground first-letter:uppercase">{priceSpread(list.map((s) => s.price))}</span>
                    <span className="mt-3 block text-sm font-medium text-primary">See {list.length} {list.length === 1 ? "service" : "services"} <span aria-hidden className="inline-block transition-transform group-hover:translate-x-0.5">→</span></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <section aria-labelledby="studios">
        <h2 id="studios" className="mt-12 text-2xl">Studios in {area.name}</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2">
          {studios.map((s) => (
            <li key={s.slug}>
              <Link href={`/providers/${s.slug}`} className="group block h-full overflow-hidden rounded-[var(--radius-lg)] border border-border bg-card transition-all hover:border-foreground/30 hover:shadow-sm">
                <div className="relative aspect-[16/9] bg-muted">
                  <Image src={s.image} alt={s.name} fill sizes="(min-width: 640px) 480px, 100vw" className="object-cover transition-transform duration-300 group-hover:scale-[1.02]" />
                </div>
                <div className="p-5">
                  <span className="block text-lg font-semibold">{s.name}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{s.modalities.join(", ")} · {s.location}</span>
                  <span className="mt-4 flex items-center justify-between gap-3">
                    {s.fromPrice > 0 ? <span className="text-sm">From <strong>{npr(s.fromPrice)}</strong></span> : <span className="text-sm text-muted-foreground">{s.services.length === 0 && NO_SERVICES}</span>}
                    <span className="shrink-0 text-sm font-medium text-primary">{s.services.length === 0 ? "View" : "View and book"} <span aria-hidden className="inline-block transition-transform group-hover:translate-x-0.5">→</span></span>
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {outlets.length > 0 && (
        <section aria-labelledby="outlets">
          <h2 id="outlets" className="mt-12 text-2xl">Outlets in {area.name}</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {outlets.map(({ provider, branch }) => (
              <li key={`${provider.slug}-${branch.slug}`}>
                <Link href={`/providers/${provider.slug}/locations/${branch.slug}`} className="group block h-full rounded-[var(--radius-lg)] border border-border bg-card p-5 transition-all hover:border-foreground/30 hover:shadow-sm">
                  <span className="block font-semibold">{provider.name} {branch.name}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{branch.city}</span>
                  <span className="mt-3 block text-sm font-medium text-primary">Address, hours, phone and booking <span aria-hidden className="inline-block transition-transform group-hover:translate-x-0.5">→</span></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AreaLayout>
  );
}
