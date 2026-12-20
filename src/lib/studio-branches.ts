/** Outlets that get their own page at /providers/<studio>/locations/<branch>, for local search. */
export type StudioBranch = {
  slug: string;
  /** The branch id in bookX, so Book opens with this outlet already picked. Omit for a one-outlet studio. */
  id?: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  image: string;
  /** The branch's own Google Business Profile on Maps. */
  googleUrl: string;
  /** One factual line about where this outlet is, so each branch page reads differently. From the address only. */
  about: string;
  /** Set from Google Maps when known; adds geo coordinates to the page's structured data. */
  lat?: number;
  lng?: number;
  /** What the page tells people they can book here. */
  intro: string;
  /** Word for the booking FAQ ("book a massage"). Defaults to massage. */
  service?: string;
  /** Shown only when known; never guessed. */
  hours?: { text: string; say: string; ld: string[] };
};

// shortcut: ids and phones copied from bookX on 2026-12-16, read from bookX if outlets start changing.
// Addresses match each branch's Google Business Profile. Photos are Nuad's own, from nuadthainepal.com.
const nuad = (slug: string, id: string, name: string, city: string, address: string, phone: string, photo: string, googleUrl: string, about: string, lat?: number, lng?: number) => ({
  slug, id, name, city, address, phone, googleUrl, about, lat, lng,
  intro: "You can book a Thai massage, facial, waxing, hair or nail service at this branch online on Zennly and pay at the spa.",
  hours: { text: "Every day, 10:00 am – 7:00 pm", say: "every day from 10 am to 7 pm", ld: ["Mo-Su 10:00-19:00"] }, image: `/images/providers/nuad-thai-spa/${photo}.jpg`,
});

/** Each studio's own website, confirmed by the owner or the case study. Feeds `sameAs` so search and AI engines tie our page to the real business. */
export const studioWebsites: Record<string, string> = {
  "nuad-thai-spa": "https://nuadthainepal.com/",
  "sami-s-brow-and-lashes": "https://www.sbal.com.np/",
};

/** `sameAs` links for structured data: the studio's website, then any extra profile (a branch's Google Maps page). */
export function sameAsLinks(providerSlug: string, ...extra: (string | undefined)[]): string[] {
  return [studioWebsites[providerSlug], ...extra].filter((u): u is string => !!u);
}

export const studioBranches: Record<string, StudioBranch[]> = {
  "nuad-thai-spa": [
    nuad("lazimpat", "b0000000-0000-0000-0000-000000000001", "Lazimpat", "Kathmandu", "Panipokhari, Lazimpat, Kathmandu 44600, Nepal", "+977-1-4002808", "lazimpat", "https://maps.google.com/?cid=9829736622706163352", "The Lazimpat outlet is at Panipokhari in central Kathmandu.", 27.730428750138067, 85.32523153069121),
    nuad("thamel", "12c76ce0-5bc1-422a-a2bf-cd1927fc81cc", "Thamel", "Kathmandu", "Paryatan Marg, Thamel, Kathmandu, Nepal", "+977-1-4546789", "thamel", "https://maps.google.com/?cid=7859558375615818019", "The Thamel outlet is on Paryatan Marg, in Kathmandu's visitor district.", 27.71517140382716, 85.31106805234062),
    nuad("sanepa", "0cdcc3e7-9e86-45f7-a282-6062b729d1e6", "Sanepa", "Lalitpur", "Kantu Hiti Marg, Sanepa, Lalitpur 44600, Nepal", "+977-1-5917921", "treatment-room", "https://maps.google.com/?cid=2712501116708151274", "The Sanepa outlet is on Kantu Hiti Marg in Lalitpur, on the Patan side of the river.", 27.68884461644248, 85.30627701774625),
    nuad("bhaisepati", "68cff5e2-425a-4432-b8e1-6809d3639d50", "Bhaisepati", "Lalitpur", "Gokul Awas Rd, Bhaisepati, Lalitpur 44600, Nepal", "+977-1-5927970", "jacuzzi", "https://maps.google.com/?cid=16450732513272133484", "The Bhaisepati outlet is on Gokul Awas Road in Lalitpur, south of the city centre.", 27.654415370769357, 85.30422894289046),
  ],
  // Address and phone from Sami's own site (sbal.com.np) and the owner; pin copied from the Google Maps pin. Hours from its Google profile, checked 2026-12-17.
  "sami-s-brow-and-lashes": [
    {
      slug: "lazimpat",
      name: "Lazimpat",
      city: "Kathmandu",
      address: "Panipokhari, Lazimpat, Kathmandu 44600, Nepal",
      phone: "+977-9705385984",
      image: "/images/providers/sami-s-brow-and-lashes/hero-reception.webp",
      googleUrl: "https://maps.app.goo.gl/bptZG6YY25Sb8ZMj9",
      about: "The studio is on Lazimpat Road at Panipokhari in Kathmandu, with parking available.",
      lat: 27.73008236481405,
      lng: 85.32545697622116,
      intro: "You can book a brow, lash or nail service at the studio online on Zennly and pay at the studio.",
      service: "brow or lash treatment",
      hours: { text: "Mon–Fri and Sun 9:00 am – 7:00 pm, Sat 10:00 am – 6:00 pm", say: "Monday to Friday and Sunday from 9 am to 7 pm, and Saturday from 10 am to 6 pm", ld: ["Mo-Fr 09:00-19:00", "Su 09:00-19:00", "Sa 10:00-18:00"] },
    },
  ],
};
