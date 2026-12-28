/** Outlets that get their own page at /providers/<studio>/locations/<branch>, for local search. */
export type StudioBranch = {
  slug: string;
  /** The branch id in bookX, so Book opens with this outlet already picked. Omit for a one-outlet studio. */
  id?: string;
  name: string;
  city: string;
  image: string;
  /** One factual line about where this outlet is, so each branch page reads differently. From the address only. */
  about: string;
  /** Set from Google Maps when known; adds geo coordinates to the page's structured data. */
  lat?: number;
  lng?: number;
  /** What the page tells people they can book here. */
  intro: string;
  /** Word for the booking FAQ ("book a massage"). Defaults to massage. */
  service?: string;
};

// ZMKT-141: address, phone, hours and Map link are NOT kept here: bookX is the only source (see branchFacts).
// Photos are Nuad's own, from nuadthainepal.com.
const nuad = (slug: string, id: string, name: string, city: string, photo: string, about: string, lat?: number, lng?: number) => ({
  slug, id, name, city, about, lat, lng,
  intro: "You can book a Thai massage, facial, waxing, hair or nail service at this branch online on Zennly and pay at the spa.",
  image: `/images/providers/nuad-thai-spa/${photo}.jpg`,
});

/** The listed outlet for a bookX branch id; a studio with one outlet on both sides needs no id. Never guessed. */
export function listedBranch(slug: string, branchId: string, branchCount: number): StudioBranch | undefined {
  const listed = studioBranches[slug] ?? [];
  const only = branchCount === 1 && listed.length === 1 && !listed[0].id ? listed[0] : undefined;
  return listed.find((b) => b.id === branchId) ?? only;
}

/** Each studio's own website, confirmed by the owner or the case study. Feeds `sameAs` so search and AI engines tie our page to the real business. */
export const studioWebsites: Record<string, string> = {
  "nuad-thai-spa": "https://nuadthainepal.com/",
  "sami-s-brow-and-lashes": "https://www.sbal.com.np/",
};

/** `sameAs` links for structured data: the studio's website, then any extra profile (a branch's Google Maps page). */
export function sameAsLinks(providerSlug: string, ...extra: (string | undefined)[]): string[] {
  return [studioWebsites[providerSlug], ...extra].filter((u): u is string => !!u);
}

/** The place line: the chosen outlet's, or only the city while a several-outlet studio has none chosen. */
export function placeFor(p: { slug: string; location: string; city: string }, branch?: { name: string; city: string }): string {
  if (branch) return `${branch.name}, ${branch.city}`;
  return (studioBranches[p.slug]?.length ?? 0) > 1 ? p.city : p.location;
}

export const studioBranches: Record<string, StudioBranch[]> = {
  "nuad-thai-spa": [
    nuad("lazimpat", "b0000000-0000-0000-0000-000000000001", "Lazimpat", "Kathmandu", "lazimpat", "The Lazimpat outlet is at Panipokhari in central Kathmandu.", 27.730428750138067, 85.32523153069121),
    nuad("thamel", "12c76ce0-5bc1-422a-a2bf-cd1927fc81cc", "Thamel", "Kathmandu", "thamel", "The Thamel outlet is on Paryatan Marg, in Kathmandu's visitor district.", 27.71517140382716, 85.31106805234062),
    nuad("sanepa", "0cdcc3e7-9e86-45f7-a282-6062b729d1e6", "Sanepa", "Lalitpur", "treatment-room", "The Sanepa outlet is on Kantu Hiti Marg in Lalitpur, on the Patan side of the river.", 27.68884461644248, 85.30627701774625),
    nuad("bhaisepati", "68cff5e2-425a-4432-b8e1-6809d3639d50", "Bhaisepati", "Lalitpur", "jacuzzi", "The Bhaisepati outlet is on Gokul Awas Road in Lalitpur, south of the city centre.", 27.654415370769357, 85.30422894289046),
  ],
  // Pin copied from the Google Maps pin. Address, phone and hours come from bookX.
  "sami-s-brow-and-lashes": [
    {
      slug: "lazimpat",
      name: "Lazimpat",
      city: "Kathmandu",
      image: "/images/providers/sami-s-brow-and-lashes/hero-reception.webp",
      about: "The studio is on Lazimpat Road at Panipokhari in Kathmandu, with parking available.",
      lat: 27.73008236481405,
      lng: 85.32545697622116,
      intro: "You can book a brow, lash or nail service at the studio online on Zennly and pay at the studio.",
      service: "brow or lash treatment",
    },
  ],
};
