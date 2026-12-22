/**
 * ZAPP-15: the app's Home tiles and banners, served by `home` so they change without an app update. No prices and no
 * service names here: bookX owns those. Pictures are ones already under public/images.
 */
import { nepalClock } from "@/lib/booking/engine-availability";

/** Where a tile or banner leads. */
export type HomeTarget =
  | { type: "search"; what: string }
  | { type: "studio"; slug: string }
  | { type: "collection"; slug: string }
  | { type: "invite" };

export type HomeBanner = {
  kind: "poster" | "section" | "offer";
  /** The small words on top. */
  label: string;
  title: string;
  line: string;
  /** The big words over the picture. */
  headline?: string;
  image: string;
  to: HomeTarget;
  /** First and last day shown (YYYY-MM-DD, Nepal time). */
  from?: string;
  until?: string;
};

const search = (what: string) => ({ type: "search", what }) as const;
const nuad = (name: string) => `/images/providers/nuad-thai-spa/${name}.jpg`;
const sami = (name: string) => `/images/providers/sami-s-brow-and-lashes/${name}.webp`;
const mood = (name: string) => `/images/mood/${name}.jpg`;

const TILES = [
  { label: "Massage", image: nuad("hero"), to: search("massage") },
  { label: "Skincare", image: mood("glow-beauty-bar-v2"), to: search("facial") },
  { label: "Lashes & brows", image: sami("gallery-lash-lift"), to: search("lash") },
  { label: "Nails", image: sami("gallery-nail-extension"), to: search("nail") },
  { label: "Spa & body", image: nuad("jacuzzi"), to: search("spa") },
  { label: "Sauna", image: mood("restore-north-fork-sauna-v2"), to: search("sauna") },
];

export const BANNERS: HomeBanner[] = [
  { kind: "poster", label: "Spa", title: "Restore & Retreat", headline: "Restore & retreat", line: "Slow mornings, doing nothing", image: nuad("treatment-room"), to: search("spa") },
  { kind: "poster", label: "Lashes · Brows", title: "Pre-Event Glow", headline: "Pre-event glow", line: "Ready for the big week", image: sami("gallery-brow-tint"), to: search("lash") },
  { kind: "poster", label: "Sauna", title: "Winter Warm-up", headline: "Winter warm-up", line: "Heat for cold Kathmandu nights", image: mood("recover-daniel-k-sauna-v2"), to: search("sauna"), until: "2027-02-28" },
  { kind: "poster", label: "Massage", title: "Slow Sunday", headline: "Slow Sunday", line: "Short resets, home by lunch", image: mood("unwind-quiet-room"), to: search("massage") },
  { kind: "offer", label: "Invite a friend", title: "Share Zennly. Get a free extra.", line: "When your friend makes their first booking, we email you your reward.", image: sami("hero-reception"), to: { type: "invite" } },
  { kind: "section", label: "Massage", title: "Massage for letting go", headline: "Let it all go", line: "Make time to unwind", image: nuad("hero"), to: search("massage") },
  { kind: "section", label: "Lashes & brows", title: "Lashes & brows for the big day", headline: "Frame your face", line: "From a quick tidy-up to a full set", image: sami("gallery-brow-tint"), to: search("lash") },
];

/** What Home shows today: nothing outside its dates, and nothing that would open an empty page. */
export function homeContent(exists: (to: HomeTarget) => boolean, now = new Date(), banners = BANNERS) {
  const today = nepalClock(now).date;
  return {
    tiles: TILES.filter((t) => exists(t.to)),
    banners: banners.filter((b) => (!b.from || today >= b.from) && (!b.until || today <= b.until) && exists(b.to)),
  };
}
