import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SiteNav } from "@/components/layout/site-nav";
import { Footer } from "@/components/layout/footer";
import { BranchCards } from "@/components/provider/studio-guides";
import { bookUrl } from "@/lib/booking/booking-route";
import { branchFacts } from "@/lib/booking/branch-facts";
import { branchCancelAnswer } from "@/lib/booking/cancel-deadline";
import { openingHoursLd, weeklyHoursRows } from "@/lib/booking/engine-availability";
import { fetchLiveServices } from "@/lib/booking/engine-live-services";
import { servicesForBranch } from "@/lib/booking/engine-shapes";
import { branchDirectionsUrl } from "@/lib/directions";
import { isVoucher } from "@/lib/providers";
import { getProvider } from "@/lib/providers-data";
import { clampDescription } from "@/lib/seo/description";
import { sameAsLinks, studioBranches } from "@/lib/studio-branches";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string; branch: string }> };

async function load(params: Props["params"]) {
  const { slug, branch: branchSlug } = await params;
  const branches = studioBranches[slug] ?? [];
  const branch = branches.find((b) => b.slug === branchSlug);
  const provider = branch && (await getProvider(slug));
  if (!branch || !provider) notFound();
  return { provider, branch, others: branches.filter((b) => b !== branch) };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { provider, branch } = await load(params);
  const title = `${provider.name} in ${branch.name}, ${branch.city} | Zennly`;
  const description = clampDescription(`${branch.about} Address, phone, opening hours and prices for ${provider.name} ${branch.name}, ${branch.city}. Book online on Zennly.`);
  const path = `/providers/${provider.slug}/locations/${branch.slug}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, title, description, images: [{ url: branch.image }] },
  };
}

export default async function BranchPage({ params }: Props) {
  const { provider, branch, others } = await load(params);
  // ZMKT-141: address, phone, hours and Map link are bookX's, from the cached live read. scopeToBranches is always on
  // here (a read only): the booking switch must not blank a branch's facts. If the read fails every one of them is
  // left out: the page never falls back to an old copy.
  const live = provider.engineProviderId ? await fetchLiveServices(provider.engineProviderId, { scopeToBranches: true }).catch(() => null) : null;
  const facts = branchFacts(live?.branchDetails, branch.id);
  const address = facts?.address ?? null;
  const phone = facts?.phone ?? null;
  const hoursRows = facts?.hours ? weeklyHoursRows(facts.hours) : null;
  const hours = hoursRows && !hoursRows.every((r) => r.open === "Hours not set") ? hoursRows : null;
  const origin = process.env.NEXT_PUBLIC_SITE_URL || "https://zennly.io";
  const studio = `${origin}/providers/${provider.slug}`;
  // ZMKT-177: services and prices are the live read's too, cut to what this branch offers (same branch rule as branchFacts).
  // No seed means the branch's list isn't known: show none, never the stored copy.
  const seed = live?.seed;
  const seedBranch = branch.id ? seed?.branches.find((b) => b.id === branch.id) : seed?.branches.length === 1 ? seed.branches[0] : undefined;
  const offered = new Set(seed && seedBranch ? servicesForBranch(seed, seedBranch.id).map((s) => s.id) : []);
  // One service per category, so the list shows the range and not ten hair colours.
  const services = [...new Map((live?.services ?? []).filter((s) => offered.has(s.id) && !isVoucher(s) && s.price > 0 && !["Other", "Packages", "Offer"].includes(s.category)).map((s) => [s.category, s])).values()];
  const npr = (n: number) => `NPR ${n.toLocaleString("en-IN")}`;
  const where = `${branch.name}, ${branch.city}`;
  // Shown on the page and published as FAQPage data from the same array, so the two always match.
  const faq = [
    { q: `Where is ${provider.name} in ${branch.name}?`, a: `${provider.name} has a branch in ${where}.${address ? ` The listed address is ${address}.` : ""}${phone ? ` The phone number is ${phone}.` : ""}` },
    ...(hours ? [{ q: `What time is ${provider.name} ${branch.name} open?`, a: `Opening hours at ${provider.name} ${branch.name}: ${hours.map((r) => `${r.day} ${r.open}`).join("; ")}.` }] : []),
    { q: `How do I book a ${branch.service ?? "massage"} at ${provider.name} ${branch.name}?`, a: `Book online on Zennly: tap "Book at ${branch.name}", choose a service, pick a day and time, and confirm.${phone ? ` You can also call the branch on ${phone}.` : ""}` },
    ...(services.length ? [{ q: `How much does ${provider.name} cost?`, a: `Prices listed on Zennly include ${services.slice(0, 3).map((s) => `${s.name} at ${npr(s.price)}`).join("; ")}. The booking page shows the current price for ${branch.name} before you confirm.` }] : []),
    // ZMKT-178: follows the studio's own switches in bookX; unread reads as off.
    { q: `Can I cancel or reschedule my booking at ${provider.name} ${branch.name}?`, a: branchCancelAnswer(live?.cancelCutoffHours, process.env.RESCHEDULE_ENABLED === "on" ? live?.rescheduleCutoffHours : null, phone ? `call ${provider.name} ${branch.name} on ${phone}` : `contact ${provider.name} ${branch.name}`) },
    { q: `Do I pay online?`, a: `No. You book on Zennly and pay at the ${branch.service ? "studio" : "spa"}.` },
  ];
  const crumbs = [
    { name: "Zennly", url: origin },
    { name: provider.name, url: studio },
    { name: where, url: `${studio}/locations/${branch.slug}` },
  ];
  const directions = address || facts?.mapsUrl ? branchDirectionsUrl(provider.name, address ?? "", facts?.mapsUrl) : null;
  const business = {
    "@type": "HealthAndBeautyBusiness",
    areaServed: where,
    sameAs: sameAsLinks(provider.slug),
    currenciesAccepted: "NPR",
    ...(directions ? { hasMap: directions } : {}),
    ...(services.length ? { makesOffer: services.map((s) => ({ "@type": "Offer", price: s.price, priceCurrency: "NPR", itemOffered: { "@type": "Service", name: s.name } })) } : {}),
    "@id": `${studio}/locations/${branch.slug}#business`,
    name: `${provider.name} ${branch.name}`,
    url: `${studio}/locations/${branch.slug}`,
    image: `${origin}${branch.image}`,
    ...(phone ? { telephone: phone } : {}),
    address: { "@type": "PostalAddress", ...(address ? { streetAddress: address } : {}), addressLocality: branch.city, addressCountry: "NP" },
    ...(facts?.hours && openingHoursLd(facts.hours).length ? { openingHours: openingHoursLd(facts.hours) } : {}),
    ...(branch.lat !== undefined && branch.lng !== undefined ? { geo: { "@type": "GeoCoordinates", latitude: branch.lat, longitude: branch.lng } } : {}),
    parentOrganization: { "@id": `${studio}#business` },
  };
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      business,
      { "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) },
      { "@type": "BreadcrumbList", itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: c.url })) },
    ],
  };
  return (
    <div className="flex min-h-full flex-col bg-background">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <SiteNav variant="solid" />
      <main className="mx-auto w-full max-w-5xl flex-1 px-6 pb-16 pt-6">
        <Link href={`/providers/${provider.slug}`} className="text-sm text-muted-foreground hover:underline">
          ← {provider.name}
        </Link>
        <div className="mt-4 grid items-center gap-8 md:grid-cols-2">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-lg)] bg-muted">
            <Image src={branch.image} alt={provider.name} fill priority sizes="(min-width: 768px) 480px, 100vw" className="object-cover" />
          </div>
          <div>
            <h1 className="text-3xl leading-tight sm:text-4xl">
              {provider.name} in {branch.name}, {branch.city}
            </h1>
            <p className="mt-4 leading-relaxed text-foreground/80">
              {branch.about} {provider.name} has {branch.service ? "a studio" : "a spa"} in {where}. {branch.intro}
            </p>
            <dl className="mt-6 space-y-3 text-sm">
              {address && <div><dt className="font-semibold">Address</dt><dd>{address}</dd></div>}
              {phone && <div><dt className="font-semibold">Phone</dt><dd><a href={`tel:${phone}`} className="underline underline-offset-2">{phone}</a></dd></div>}
              {hours && (
                <div>
                  <dt className="font-semibold">Opening hours</dt>
                  <dd>
                    <ul>
                      {hours.map((r) => (
                        <li key={r.day} className="flex justify-between gap-4"><span>{r.day}</span><span className="tabular-nums text-muted-foreground">{r.open}</span></li>
                      ))}
                    </ul>
                  </dd>
                </div>
              )}
            </dl>
            <div className="mt-8 flex flex-wrap gap-2 lg:flex-nowrap">
              <Link href={bookUrl(provider.slug, "services", branch.id ? { branch: branch.id } : {})} className="inline-flex min-h-12 items-center rounded-[var(--radius-full)] bg-accent whitespace-nowrap px-4 text-sm font-semibold text-accent-foreground">
                Book at {branch.name}
              </Link>
              {directions && (
                <a href={directions} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center rounded-[var(--radius-full)] border border-border whitespace-nowrap px-4 text-sm font-semibold">
                  Get directions
                </a>
              )}
            </div>
          </div>
        </div>
        {services.length > 0 && (
          <>
            <h2 className="mt-14 text-2xl">Services and prices</h2>
            <ul className="mt-4 divide-y divide-border rounded-[var(--radius-lg)] border border-border">
              {services.map((s) => (
                <li key={s.id} className="flex items-baseline justify-between gap-4 px-5 py-3">
                  <span>
                    {s.name}
                    <span className="block text-xs text-muted-foreground">{s.category} · {s.durations[0]} min</span>
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums">{npr(s.price)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-muted-foreground">
              A sample of what {provider.name} lists. <Link href={bookUrl(provider.slug, "services", branch.id ? { branch: branch.id } : {})} className="underline underline-offset-2">See every service at {branch.name}</Link>
            </p>
          </>
        )}
        {services.length > 1 && (
          <>
            <h2 className="mt-14 text-2xl">Prices at {provider.name} in {branch.name}</h2>
            <p className="mt-4 leading-relaxed text-foreground/80">
              Across the {services.length} treatments listed here, prices run from {npr(Math.min(...services.map((s) => s.price)))} to {npr(Math.max(...services.map((s) => s.price)))}. You book on Zennly and pay at the {branch.service ? "studio" : "spa"}, not online.
            </p>
          </>
        )}
        <h2 className="mt-14 text-2xl">Questions about {provider.name} in {branch.name}</h2>
        <div className="mt-4 flex flex-col gap-3">
          {faq.map((f) => (
            <details key={f.q} className="group rounded-[var(--radius-lg)] border border-border bg-card p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold">
                {f.q}
                <span aria-hidden className="text-muted-foreground transition-transform duration-150 group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
        <p className="mt-10 text-sm text-muted-foreground">
          More in the area: <Link href={`/areas/${branch.slug}`} className="underline underline-offset-2">spas and salons in {branch.name}</Link>, <Link href={`/areas/${branch.city.toLowerCase()}`} className="underline underline-offset-2">spas and salons in {branch.city}</Link>.
        </p>
        {others.length > 0 && (
          <>
            <h2 className="mt-14 text-2xl">Other {provider.name} branches</h2>
            <BranchCards slug={provider.slug} name={provider.name} branches={others} />
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
