import type { Provider, Service } from "./providers";
import { studioBranches } from "./studio-branches";

/**
 * Places that get their own page at /areas/<slug>, and treatments that get /areas/<slug>/<service>.
 * A page exists only when a real studio is there (and, for a treatment, lists it), so none is empty.
 * Intros are facts from the branch addresses only: needs-verification before adding landmarks.
 */
export type Area = { slug: string; name: string; city: string; intro: string };

export const areas: Area[] = [
  { slug: "kathmandu", name: "Kathmandu", city: "Kathmandu", intro: "Kathmandu is Nepal's capital. Studios on Zennly are in Lazimpat and Thamel, with more across the valley in Lalitpur." },
  { slug: "lalitpur", name: "Lalitpur", city: "Lalitpur", intro: "Lalitpur, also called Patan, lies across the Bagmati river from Kathmandu. Studios on Zennly are in Sanepa and Bhaisepati." },
  { slug: "lazimpat", name: "Lazimpat", city: "Kathmandu", intro: "Lazimpat is a central Kathmandu neighbourhood around Panipokhari." },
  { slug: "thamel", name: "Thamel", city: "Kathmandu", intro: "Thamel is Kathmandu's best-known visitor district, on Paryatan Marg." },
  { slug: "sanepa", name: "Sanepa", city: "Lalitpur", intro: "Sanepa is a Lalitpur neighbourhood on Kantu Hiti Marg." },
  { slug: "bhaisepati", name: "Bhaisepati", city: "Lalitpur", intro: "Bhaisepati is a Lalitpur neighbourhood on Gokul Awas Road, south of the centre." },
];

export type ServiceKind = { slug: string; label: string; plural: string; match: RegExp };

export const serviceKinds: ServiceKind[] = [
  { slug: "massage", label: "Massage", plural: "massage", match: /massage|reflexology|compress/i },
  { slug: "facial", label: "Facial", plural: "facials", match: /facial/i },
  { slug: "waxing", label: "Waxing", plural: "waxing", match: /wax/i },
  { slug: "hair", label: "Hair", plural: "hair services", match: /hair|keratin|smoothening|straighten/i },
  { slug: "nails", label: "Nails", plural: "nails, manicure and pedicure", match: /nail|mani|pedi/i },
  { slug: "lashes", label: "Lashes", plural: "lash extensions and lifts", match: /lash/i },
  // Three pages, not one: threading (NPR 150 to 700), brow styling (349 to 8,000) and permanent brows (25,000+)
  // are different searches at different prices. Each service lands on exactly one of them.
  { slug: "threading", label: "Threading", plural: "threading", match: /threading/i },
  { slug: "brows", label: "Brows", plural: "brow shaping and lamination", match: /^(?!.*(threading|microblad|nano brows|combo brows|cosmetic brow)).*brow/i },
  { slug: "microblading", label: "Microblading", plural: "microblading and nano brows", match: /microblad|nano brows|combo brows|cosmetic brow/i },
];

export const getArea = (slug: string) => areas.find((a) => a.slug === slug);
export const getServiceKind = (slug: string) => serviceKinds.find((s) => s.slug === slug);

/** Studios in an area: by city, by listed neighbourhood, or by having a branch there. */
export function studiosIn(area: Area, providers: Provider[]): Provider[] {
  return providers.filter(
    (p) =>
      p.city === area.name ||
      p.areas?.includes(area.name) ||
      (studioBranches[p.slug] ?? []).some((b) => b.name === area.name || b.city === area.name),
  );
}

/** Branch outlets inside an area, for linking to their own pages. */
export function branchesIn(area: Area, studios: Provider[]) {
  return studios.flatMap((p) =>
    (studioBranches[p.slug] ?? []).filter((b) => b.name === area.name || b.city === area.name).map((branch) => ({ provider: p, branch })),
  );
}

/** Priced services of this kind across the studios, cheapest first. */
export function servicesOfKind(kind: ServiceKind, studios: Provider[]): (Service & { studio: Provider })[] {
  return studios
    .flatMap((p) => p.services.filter((s) => s.price > 0 && kind.match.test(`${s.name} ${s.category}`)).map((s) => ({ ...s, studio: p })))
    .sort((a, b) => a.price - b.price);
}

/** Every page that can exist right now, for the sitemap and the footer. */
export function areaPages(providers: Provider[]): { area: Area; kind?: ServiceKind }[] {
  return areas.flatMap((area) => {
    const studios = studiosIn(area, providers);
    if (studios.length === 0) return [];
    return [{ area }, ...serviceKinds.filter((k) => servicesOfKind(k, studios).length > 0).map((kind) => ({ area, kind }))];
  });
}

export const npr = (n: number) => `NPR ${n.toLocaleString("en-IN")}`;

/**
 * The price range to put in a title or answer. A list's cheapest and dearest items are often odd ones
 * (a per-strand colour at NPR 200, microblading at NPR 34,999), so with six or more prices it is the
 * middle half, rounded; the full list is still on the page. `prices` must be sorted ascending.
 */
export function priceSpread(prices: number[]): string {
  const n = prices.length;
  if (n < 6) return prices[0] === prices[n - 1] ? npr(prices[0]) : `${npr(prices[0])} to ${npr(prices[n - 1])}`;
  const round = (v: number) => (v >= 1000 ? Math.round(v / 100) * 100 : Math.round(v / 50) * 50);
  const lo = round(prices[Math.floor((n - 1) * 0.25)]);
  const hi = round(prices[Math.ceil((n - 1) * 0.75)]);
  return lo === hi ? `most ${npr(lo)}` : `most ${npr(lo)} to ${npr(hi)}`;
}
