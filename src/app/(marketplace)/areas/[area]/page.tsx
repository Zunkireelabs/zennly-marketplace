import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AreaLayout, jsonLdGraph, type Faq } from "@/components/area/area-layout";
import { areas, branchesIn, getArea, npr, serviceKinds, servicesOfKind, studiosIn } from "@/lib/areas";
import { getProvidersWithLiveServices } from "@/lib/areas-data";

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
  const title = `Spas and salons in ${area.name} | Zennly`;
  const description = `Book ${studios.length === 1 ? "a studio" : `${studios.length} studios`} in ${area.name}: ${kinds.slice(0, 4).map((k) => k.plural).join(", ")}. See prices in NPR and book online on Zennly.`.slice(0, 160);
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
    ...(outlets.length ? [{ q: `Where in ${area.name} are the outlets?`, a: outlets.map(({ provider, branch }) => `${provider.name} ${branch.name}: ${branch.address}`).join(". ") + "." }] : []),
    ...kinds.slice(0, 3).map((k) => {
      const list = servicesOfKind(k, studios);
      return { q: `How much does ${k.label.toLowerCase()} cost in ${area.name}?`, a: `${k.label} on Zennly in ${area.name} starts from ${npr(list[0].price)} at ${list[0].studio.name}. The booking page shows the current price.` };
    }),
    { q: "How do I book?", a: "Open a studio on Zennly, choose a service, pick a day and time, and confirm. You can pay at the studio." },
  ];
  const crumbs = [{ name: "Zennly", path: "/" }, { name: area.name, path }];
  return (
    <AreaLayout
      h1={`Spas and salons in ${area.name}`}
      answer={answer}
      crumbs={crumbs}
      faq={faq}
      jsonLd={jsonLdGraph(origin, { type: "CollectionPage", path, name: `Spas and salons in ${area.name}`, description: answer }, crumbs, faq, studios.map((s) => ({ name: s.name, path: `/providers/${s.slug}` })))}
      links={[
        ...areas.filter((a) => a.slug !== area.slug).map((a) => ({ label: `Spas in ${a.name}`, href: `/areas/${a.slug}` })),
        ...kinds.map((k) => ({ label: `${k.label} in ${area.name}`, href: `${path}/${k.slug}` })),
      ]}
    >
      <h2 className="mt-10 text-2xl">Studios in {area.name}</h2>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {studios.map((s) => (
          <li key={s.slug}>
            <Link href={`/providers/${s.slug}`} className="block h-full rounded-[var(--radius-lg)] border border-border bg-card p-5 hover:bg-muted">
              <span className="font-semibold">{s.name}</span>
              <span className="block text-sm text-muted-foreground">{s.modalities.join(", ")} · {s.location}</span>
              {s.fromPrice > 0 && <span className="mt-1 block text-sm">From {npr(s.fromPrice)}</span>}
            </Link>
          </li>
        ))}
      </ul>
      {outlets.length > 0 && (
        <>
          <h2 className="mt-10 text-2xl">Outlets in {area.name}</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {outlets.map(({ provider, branch }) => (
              <li key={`${provider.slug}-${branch.slug}`}>
                <Link href={`/providers/${provider.slug}/locations/${branch.slug}`} className="block h-full rounded-[var(--radius-lg)] border border-border bg-card p-5 hover:bg-muted">
                  <span className="font-semibold">{provider.name} {branch.name}</span>
                  <span className="block text-sm text-muted-foreground">{branch.address}</span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </AreaLayout>
  );
}
