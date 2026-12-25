import type { Metadata } from "next";
import Link from "next/link";
import { Nav } from "@/components/layout/nav";
import { Footer } from "@/components/layout/footer";
import { Hero } from "@/components/home/hero";
import { NoStudios } from "@/components/home/no-studios";
import { DiscoveryRow } from "@/components/home/discovery-row";
import { Recommended } from "@/components/home/recommended";
import { BestRated } from "@/components/home/best-rated";
import { NewToZennly } from "@/components/home/new-to-zennly";
import { AllInOne } from "@/components/home/all-in-one";
import { PromoBanners } from "@/components/home/promo-banners";
import { Collections } from "@/components/home/collections";
import { ValueProps } from "@/components/home/value-props";
import { ProviderPitch } from "@/components/home/provider-pitch";
import { Reviews } from "@/components/home/reviews";
import { SocialProof } from "@/components/home/social-proof";
import { getHomeRails } from "@/lib/home-rails";
import { getCollectionTiles } from "@/lib/collections";

// Regenerate at most every 5 minutes, so database edits reach the homepage without a redeploy.
export const revalidate = 300;

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://zennly.io";

// The homepage is what Google matches the brand search "zennly" to (it held position ~2.8 for
// that query before the marketing site moved to /businesses). It had no canonical, Open Graph
// or structured data after the move; this restores them. The Organization @id and the
// disambiguation are the SAME ones /businesses publishes, so the entity stays one entity.
export const metadata: Metadata = {
  title: { absolute: "Zennly: book spas, salons and massage in Kathmandu" },
  description:
    "Book Thai massage, facials, lashes, brows, nails and hair at spas and salons in Kathmandu and Lalitpur. See prices in NPR and book online on Zennly.",
  alternates: { canonical: SITE_URL },
  openGraph: {
    type: "website",
    siteName: "Zennly",
    url: SITE_URL,
    title: "Zennly: book spas, salons and wellness studios",
    description: "Curated providers. Real reviews. Book in seconds.",
    locale: "en_NP",
    images: [{ url: `${SITE_URL}/businesses/assets/images/og-default.jpg`, width: 1200, height: 630 }],
  },
  twitter: { card: "summary_large_image" },
};

const homeJsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "Zennly",
      url: SITE_URL,
      logo: { "@type": "ImageObject", url: `${SITE_URL}/businesses/assets/images/logo.png` },
      disambiguatingDescription:
        "Zennly (zennly.io) is a booking marketplace and booking software for service businesses. It is not related to zennly.org, and it is not the Zenly social map app (Snap Inc.).",
      parentOrganization: { "@type": "Organization", name: "Zunkiree Labs", url: "https://zunkireelabs.com" },
      sameAs: [
        "https://www.g2.com/products/zennly",
        "https://www.goodfirms.co/software/zennly",
        "https://share.google/OMw78VXlwqW4GTaON",
        "https://www.capterra.com/p/10263080/Zennly/",
        "https://www.softwareadvice.com.au/software/764131/Zennly",
        "https://www.getapp.com.au/software/2367946/zennly",
        "https://www.wikidata.org/wiki/Q142026487",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "Zennly",
      inLanguage: "en",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
  ],
};

export default async function Home() {
  const [rails, collections] = await Promise.all([getHomeRails(), getCollectionTiles()]);

  return (
    <div className="relative flex min-h-full flex-col bg-background">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeJsonLd) }} />
      <Nav />
      <main className="flex-1 pb-24">
        <Hero destinations={rails.destinations} searchIndex={rails.searchIndex} />
        {!rails.hasStudios && <NoStudios />}
        <DiscoveryRow intents={rails.discoveryIntents} />
        <Recommended providers={rails.recommended} />
        <BestRated {...rails.bestRated} />
        <NewToZennly providers={rails.newToZennly} />
        <AllInOne providers={rails.allInOne} />
        <PromoBanners />
        <Collections collections={collections} />
        <ValueProps />
        <SocialProof />
        <ProviderPitch />
        <Reviews />
      
{/* SEOAI:FAQ:START */}<><section className="mx-auto max-w-4xl px-5 py-10"><h2 className="text-2xl font-semibold">Questions</h2><div className="mt-6 flex flex-col gap-3" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "<details class=\"group rounded-[var(--radius-lg)] border border-border bg-card p-5\"><summary class=\"flex cursor-pointer list-none items-center justify-between gap-4 font-semibold\">What is Zennly and how can it help me?<span aria-hidden=\"true\" class=\"text-muted-foreground transition-transform duration-150 group-open:rotate-45\">+</span></summary><p class=\"mt-3 text-sm leading-relaxed text-muted-foreground\">Zennly is one place to find and book spas, salons and wellness studios near you.</p></details><details class=\"group rounded-[var(--radius-lg)] border border-border bg-card p-5\"><summary class=\"flex cursor-pointer list-none items-center justify-between gap-4 font-semibold\">How can I find a good spa or salon near me on Zennly?<span aria-hidden=\"true\" class=\"text-muted-foreground transition-transform duration-150 group-open:rotate-45\">+</span></summary><p class=\"mt-3 text-sm leading-relaxed text-muted-foreground\">Search your city or area and see the studios close to you. No need to ask around.</p></details><details class=\"group rounded-[var(--radius-lg)] border border-border bg-card p-5\"><summary class=\"flex cursor-pointer list-none items-center justify-between gap-4 font-semibold\">What kind of services and treatments can I book on Zennly?<span aria-hidden=\"true\" class=\"text-muted-foreground transition-transform duration-150 group-open:rotate-45\">+</span></summary><p class=\"mt-3 text-sm leading-relaxed text-muted-foreground\">Massage, lashes and brows, skincare, sauna and more.</p></details><details class=\"group rounded-[var(--radius-lg)] border border-border bg-card p-5\"><summary class=\"flex cursor-pointer list-none items-center justify-between gap-4 font-semibold\">How do I book an appointment at a spa or salon on Zennly?<span aria-hidden=\"true\" class=\"text-muted-foreground transition-transform duration-150 group-open:rotate-45\">+</span></summary><p class=\"mt-3 text-sm leading-relaxed text-muted-foreground\">Pick a studio, choose your service and a time that suits you, and confirm.</p></details><details class=\"group rounded-[var(--radius-lg)] border border-border bg-card p-5\"><summary class=\"flex cursor-pointer list-none items-center justify-between gap-4 font-semibold\">What can I do if the time slot I want is already taken?<span aria-hidden=\"true\" class=\"text-muted-foreground transition-transform duration-150 group-open:rotate-45\">+</span></summary><p class=\"mt-3 text-sm leading-relaxed text-muted-foreground\">Choose another slot, or look at other studios nearby.</p></details><details class=\"group rounded-[var(--radius-lg)] border border-border bg-card p-5\"><summary class=\"flex cursor-pointer list-none items-center justify-between gap-4 font-semibold\">Can I book an appointment for my family, partner or a friend?<span aria-hidden=\"true\" class=\"text-muted-foreground transition-transform duration-150 group-open:rotate-45\">+</span></summary><p class=\"mt-3 text-sm leading-relaxed text-muted-foreground\">Yes. You can book for your mom, your partner or a friend, even as a surprise.</p></details>" }} /></section><script type="application/ld+json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "{\"@type\":\"FAQPage\",\"@context\":\"https://schema.org\",\"mainEntity\":[{\"name\":\"What is Zennly and how can it help me?\",\"@type\":\"Question\",\"acceptedAnswer\":{\"text\":\"Zennly is one place to find and book spas, salons and wellness studios near you.\",\"@type\":\"Answer\"}},{\"name\":\"How can I find a good spa or salon near me on Zennly?\",\"@type\":\"Question\",\"acceptedAnswer\":{\"text\":\"Search your city or area and see the studios close to you. No need to ask around.\",\"@type\":\"Answer\"}},{\"name\":\"What kind of services and treatments can I book on Zennly?\",\"@type\":\"Question\",\"acceptedAnswer\":{\"text\":\"Massage, lashes and brows, skincare, sauna and more.\",\"@type\":\"Answer\"}},{\"name\":\"How do I book an appointment at a spa or salon on Zennly?\",\"@type\":\"Question\",\"acceptedAnswer\":{\"text\":\"Pick a studio, choose your service and a time that suits you, and confirm.\",\"@type\":\"Answer\"}},{\"name\":\"What can I do if the time slot I want is already taken?\",\"@type\":\"Question\",\"acceptedAnswer\":{\"text\":\"Choose another slot, or look at other studios nearby.\",\"@type\":\"Answer\"}},{\"name\":\"Can I book an appointment for my family, partner or a friend?\",\"@type\":\"Question\",\"acceptedAnswer\":{\"text\":\"Yes. You can book for your mom, your partner or a friend, even as a surprise.\",\"@type\":\"Answer\"}}]}" }} /></>{/* SEOAI:FAQ:END */}

{/* SEOAI:INTERNALLINKS:START */}<section className="mx-auto max-w-4xl px-5 pb-10 pt-10 sm:pb-28">
          <h2 className="text-2xl font-semibold">More guides</h2>
          <Link
            href="/collections/pre-event-glow"
            className="group mt-6 flex items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-5 transition-colors duration-150 hover:bg-muted"
          >
            <div>
              <h3 className="font-semibold">Pre-Event Glow</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                Skin, lashes and hair, booked in the right order. Start a week out for facials, finish the day before
                with lashes and a blow-dry.
              </p>
            </div>
            <span aria-hidden="true" className="text-muted-foreground transition-transform duration-150 group-hover:translate-x-1">
              →
            </span>
          </Link>
        </section>{/* SEOAI:INTERNALLINKS:END */}
</main>
      <Footer />
    </div>
  );
}
