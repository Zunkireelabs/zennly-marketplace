import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AreaLayout, jsonLdGraph, type Faq } from "@/components/area/area-layout";
import { areas, getArea, getServiceKind, npr, priceSpread, serviceKinds, servicesOfKind, studiosIn } from "@/lib/areas";
import { getProvidersWithLiveServices } from "@/lib/areas-data";
import { formatDuration } from "@/lib/providers";

export const revalidate = 300;

type Props = { params: Promise<{ area: string; service: string }> };

async function load(params: Props["params"]) {
  const { area: a, service: s } = await params;
  const area = getArea(a);
  const kind = getServiceKind(s);
  if (!area || !kind) notFound();
  const all = await getProvidersWithLiveServices();
  const studios = studiosIn(area, all);
  const list = servicesOfKind(kind, studios);
  if (list.length === 0) notFound();
  return { area, kind, studios, all, list };
}

const prices = (l: { price: number }[]) => l.map((s) => s.price);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { area, kind, list } = await load(params);
  const noun = ({ hair: "hair salon", nails: "nail salon", lashes: "lash extensions", threading: "eyebrow threading", brows: "eyebrow lamination", microblading: "microblading" } as Record<string, string>)[kind.slug] ?? kind.label.toLowerCase();
  const nounCap = `${noun[0].toUpperCase()}${noun.slice(1)}`;
  const title = `${nounCap} in ${area.name}: ${priceSpread(prices(list))} | Zennly`;
  const description = `${nounCap} in ${area.name}, Nepal: ${list.length} service${list.length === 1 ? "" : "s"}, ${priceSpread(prices(list))}. Compare prices and book online on Zennly, pay at the studio.`.slice(0, 160);
  const path = `/areas/${area.slug}/${kind.slug}`;
  return { title, description, alternates: { canonical: path }, openGraph: { type: "website", url: path, title, description, images: [{ url: "/businesses/assets/images/og-default.jpg", width: 1200, height: 630 }] } };
}

export default async function AreaServicePage({ params }: Props) {
  const { area, kind, studios, all, list } = await load(params);
  const origin = process.env.NEXT_PUBLIC_SITE_URL || "https://zennly.io";
  const areaPath = `/areas/${area.slug}`;
  const path = `${areaPath}/${kind.slug}`;
  const cheapest = list[0];
  const studioList = [...new Set(list.map((s) => s.studio.name))];
  const studioNames = studioList.join(" and ");
  const n = `${list.length} ${kind.label.toLowerCase()} service${list.length === 1 ? "" : "s"}`;
  // The words people search with: "hair salon", "nail salon", "lash extensions", "eyebrow threading".
  const noun = ({ hair: "hair salon", nails: "nail salon", lashes: "lash extensions", threading: "eyebrow threading", brows: "eyebrow lamination", microblading: "microblading" } as Record<string, string>)[kind.slug] ?? kind.label.toLowerCase();
  const answer = `${kind.label} in ${area.name} costs ${priceSpread(prices(list))}. The full list runs from ${npr(cheapest.price)} (${cheapest.name} at ${cheapest.studio.name}) to ${npr(list[list.length - 1].price)}. ${studioNames} ${studioList.length > 1 ? "list" : "lists"} ${n} here. Prices are what the studios list on Zennly and can change, so the booking page shows the current price.`;
  const faq: Faq[] = [
    { q: `How much does ${kind.label.toLowerCase()} cost in ${area.name}?`, a: `${priceSpread(prices(list))[0].toUpperCase()}${priceSpread(prices(list)).slice(1)}, depending on the service and its length.` },
    { q: `Where can I get ${kind.label.toLowerCase()} in ${area.name}?`, a: `${studioNames}, bookable on Zennly.` },
    { q: `Which is the best ${noun} near ${area.name}?`, a: `${studioNames} ${studioList.length > 1 ? "are" : "is"} on Zennly in ${area.name}. Compare the ${n} and prices (${priceSpread(prices(list))}), then book the one that suits you.` },
    { q: `Can I book ${noun} in ${area.name} online?`, a: `Yes. Book ${studioNames} on Zennly: choose the service, pick a day and time, and confirm. You pay at the studio.` },
    { q: "How do I book?", a: "Open the studio on Zennly, choose the service, pick a day and time, and confirm. You can pay at the studio." },
  ];
  const crumbs = [{ name: "Zennly", path: "/" }, { name: area.name, path: areaPath }, { name: kind.label, path }];
  const shown = list.slice(0, 15);
  return (
    <AreaLayout
      h1={`${kind.label} in ${area.name}: prices and booking`}
      answer={answer}
      crumbs={crumbs}
      faq={faq}
      jsonLd={jsonLdGraph(origin, { type: "CollectionPage", path, name: `${kind.label} in ${area.name}`, description: answer }, crumbs, faq, [...new Map(list.map((s) => [s.studio.slug, s.studio])).values()].map((s) => ({ name: s.name, path: `/providers/${s.slug}` })))}
      links={[
        { label: `All spas and salons in ${area.name}`, href: areaPath },
        ...serviceKinds.filter((k) => k.slug !== kind.slug && servicesOfKind(k, studios).length > 0).map((k) => ({ label: `${k.label} in ${area.name}`, href: `${areaPath}/${k.slug}` })),
        ...areas.filter((a) => a.slug !== area.slug && servicesOfKind(kind, studiosIn(a, all)).length > 0).map((a) => ({ label: `${kind.label} in ${a.name}`, href: `/areas/${a.slug}/${kind.slug}` })),
      ]}
    >
      <h2 className="mt-10 text-2xl">{kind.label} services and prices in {area.name}</h2>
      <ul className="mt-4 divide-y divide-border rounded-[var(--radius-lg)] border border-border">
        {shown.map((s) => (
          <li key={s.id} className="flex items-baseline justify-between gap-4 px-5 py-3">
            <span>
              {s.name}
              <Link href={`/providers/${s.studio.slug}`} className="block text-xs text-muted-foreground underline-offset-2 hover:underline">{s.studio.name}{s.durations[0] ? ` · ${formatDuration(s.durations)}` : ""}</Link>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{npr(s.price)}</span>
          </li>
        ))}
      </ul>
      {list.length > shown.length && <p className="mt-3 text-sm text-muted-foreground">{list.length - shown.length} more on the studio page.</p>}
      <h2 className="mt-10 text-2xl">{kind.label} by studio in {area.name}</h2>
      <ul className="mt-4 divide-y divide-border rounded-[var(--radius-lg)] border border-border">
        {[...new Map(list.map((s) => [s.studio.slug, s.studio])).values()].map((studio) => {
          const own = list.filter((s) => s.studio.slug === studio.slug);
          return (
            <li key={studio.slug} className="flex items-baseline justify-between gap-4 px-5 py-3">
              <span>
                <Link href={`/providers/${studio.slug}`} className="underline-offset-2 hover:underline">{studio.name}</Link>
                <span className="block text-xs text-muted-foreground">{own.length} {kind.label.toLowerCase()} service{own.length === 1 ? "" : "s"}</span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{priceSpread(own.map((s) => s.price))}</span>
            </li>
          );
        })}
      </ul>
    </AreaLayout>
  );
}
