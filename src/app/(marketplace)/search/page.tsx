import type { Metadata } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import { Nav } from "@/components/layout/nav";
import { SearchBar } from "@/components/search/search-bar";
import { SearchExperience } from "@/components/search/search-experience";
import { getHomeRails } from "@/lib/home-rails";
import { searchStudios } from "@/lib/search";

export const metadata: Metadata = {
  title: "Find spas and salons in Kathmandu | Zennly",
  description: "Search spas and salons in Kathmandu and Lalitpur by place or treatment. See prices in NPR on a list or a map, and book online.",
  // Every filter combination is the same page for search engines.
  alternates: { canonical: "/search" },
  openGraph: { type: "website", url: "/search", title: "Find spas and salons in Kathmandu | Zennly", description: "Search spas and salons in Kathmandu and Lalitpur by place or treatment. See prices in NPR on a list or a map, and book online.", images: [{ url: "/businesses/assets/images/og-default.jpg", width: 1200, height: 630 }] },
};

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// Depends on the query string, so it renders per request.
export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const query = {
    where: one(sp.where).slice(0, 80),
    what: one(sp.what).slice(0, 80),
    date: one(sp.date).slice(0, 10),
    time: one(sp.time).slice(0, 20),
  };
  const view = one(sp.view) === "map" ? "map" : "list";
  // The nav and the phone's search box share one read, so the search data is sent once.
  const [found, { destinations, searchIndex }] = await Promise.all([searchStudios(query), getHomeRails()]);

  return (
    <div className="relative flex h-dvh flex-col bg-background">
      <Nav variant="solid" search={{ destinations, searchIndex }} />
      <SearchExperience
        {...found}
        query={query}
        initialView={view}
        phoneSearch={<SearchBar key={Object.values(query).join("|")} variant="compact" initial={query} destinations={destinations} searchIndex={searchIndex} />}
      />
    </div>
  );
}
