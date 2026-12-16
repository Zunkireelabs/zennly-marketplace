/**
 * Realistic-looking placeholder data for the showcase-first homepage.
 * Shaped plausibly against the eventual Provider/Service model (see docs/PRODUCT_CONTEXT.md §4)
 * so wiring in real data later isn't a rebuild — this is not live data.
 */

export const heroFeature = {
  practitionerName: "Maya Chen",
  studioName: "Studio Lumen",
  location: "Portland, OR",
  tagline: "A quiet hour, just for you",
  serviceLabel: "Deep tissue massage",
};

/**
 * Promotional banners — image-led offer banners for provider offers, per
 * docs/PRODUCT_CONTEXT.md §7.9 (decision reversed 2026-09-26; originally excluded, now
 * intentionally added). Structure adapted from StayVista's brand-collab banner strip
 * (docs/research/refs/stayvista.md ~line 324), own copy/imagery only — no coupon codes or
 * pricing claims, since payment/discount mechanics are still undecided (§6).
 */
export const promoBanners: {
  badge: string;
  headline: string;
  /** Optional: a banner with no honest, settled claim to make should omit this rather than invent one. */
  subcopy?: string;
  ctaLabel: string;
  /** Where the banner goes. Never "#": a link to nowhere is a dead end for visitors and for search engines. */
  href: string;
  tone: string;
  image: string;
  alt: string;
}[] = [
  {
    badge: "New here",
    headline: "First Visit, On Us",
    // The business demo is free ("Book a Free 20-Minute Demo" on /businesses/demo), so the claim is true.
    subcopy: "Run a spa, salon or gym? Book a free 20-minute demo of Zennly.",
    ctaLabel: "Book a free demo",
    href: "/businesses/demo",
    tone: "linear-gradient(135deg, #e9e9e9, #d8d8d8)",
    image: "/images/promo/first-visit-banner.jpg",
    alt: "A relaxing spa scene with candles, soft towels, and fresh flowers",
  },
  {
    badge: "Referral",
    headline: "Refer a Friend, Get a Free Extra",
    subcopy: "When a friend you invite makes their first booking, you get a free extra at a participating studio.",
    ctaLabel: "Get your link",
    href: "/refer",
    tone: "linear-gradient(135deg, #eaeaea, #d9d9d9)",
    image:
      "https://images.pexels.com/photos/6299359/pexels-photo-6299359.jpeg?auto=compress&cs=tinysrgb&w=1600",
    alt: "Two friends laughing together outside on a sunny day",
  },
];

/** Compressed value pillars — no paragraphs, per docs/PRODUCT_CONTEXT.md §7.4. */
/**
 * `word`/`subword` split the title into the two-tier display treatment adapted from Le
 * Collectionist's value-prop band (big serif word + small tracked subword, e.g. their
 * "UNIQUE / HOMES") — structure only, own copy (see DESIGN_ORCHESTRATOR.md reference principle).
 */
export const valueProps = [
  {
    word: "Curated",
    subword: "Providers",
    description: "Every studio and practitioner is reviewed before they're listed.",
  },
  {
    word: "Verified",
    subword: "& Trusted",
    description: "Real reviews, real people — no anonymous ratings.",
  },
  {
    word: "Book",
    subword: "in Seconds",
    description: "See availability and confirm without back-and-forth.",
  },
];

/**
 * Provider-acquisition pitch — structurally adapted from Fresha's "Fresha for business"
 * block (headline + subcopy + CTA + trust stat, paired with a product image), own copy.
 * `previewName`/`previewLocation`/`previewRating` intentionally match the Studio Lumen entry
 * used in heroFeature and the homepage rails (lib/home-rails.ts) so the placeholder universe stays coherent.
 */
export const providerPitch = {
  eyebrow: "For Businesses",
  headline: "Zennly for Business",
  subcopy:
    "Reach self-care clients who are already looking for what you offer. List your studio free — no setup fees, no long-term contracts.",
  ctaLabel: "List Your Business",
  statLabel: "Rated 5.0 by early providers",
  previewName: "Studio Lumen",
  previewLocation: "Portland, OR",
  previewRating: 4.9,
};

/** Human social proof — named stories, not star ratings, docs/PRODUCT_CONTEXT.md §7.5. */
/**
 * `video`/`poster`/`videoAlt` back the video-card carousel treatment, structurally adapted
 * from StayVista's "Stay like the stars" video rail (poster + play button, click to play) —
 * own content, sourced the same way as hero.tsx's HERO_VIDEOS. See docs/PRODUCT_CONTEXT.md
 * §7.5 (human stories, not star ratings) and the reference principle in §2.
 */
export const socialProofStories = [
  {
    name: "Priya R.",
    location: "Austin, TX",
    story: "My Sunday reset now starts with an hour at Willow & Stone.",
    tone: "linear-gradient(135deg, #ebebeb, #dadada)",
    video: "https://videos.pexels.com/video-files/4809192/4809192-uhd_2560_1440_30fps.mp4",
    poster:
      "https://images.pexels.com/videos/4809192/pexels-photo-4809192.jpeg?auto=compress&w=1260&h=750&dpr=1",
    videoAlt: "Aerial view of a woman relaxing on a sun lounger by the poolside",
  },
  {
    name: "Daniel K.",
    location: "Brooklyn, NY",
    story: "Found a sauna studio two blocks from home I didn't know existed.",
    tone: "linear-gradient(135deg, #ededed, #dcdcdc)",
    video: "https://videos.pexels.com/video-files/9145754/9145754-uhd_1440_2732_25fps.mp4",
    poster:
      "https://images.pexels.com/videos/9145754/pexels-photo-9145754.jpeg?auto=compress&w=1260&h=750&dpr=1",
    videoAlt: "A soothing scene of a person relaxing in a steam-filled sauna",
  },
  {
    name: "Aisha M.",
    location: "Denver, CO",
    story: "Booked a same-day facial before a friend's wedding — no stress.",
    tone: "linear-gradient(135deg, #ececec, #dbdbdb)",
    video: "https://videos.pexels.com/video-files/31797386/13546185_1080_1920_60fps.mp4",
    poster:
      "https://images.pexels.com/videos/31797386/pexels-photo-31797386.jpeg?auto=compress&w=1260&h=750&dpr=1",
    videoAlt: "Relaxing spa facial treatment at a wellness center",
  },
  {
    name: "Marcus T.",
    location: "Seattle, WA",
    story: "Breathwork before my Monday standups changed everything.",
    tone: "linear-gradient(135deg, #eeeeee, #dddddd)",
    video: "https://videos.pexels.com/video-files/6955518/6955518-hd_1080_1920_25fps.mp4",
    poster:
      "https://images.pexels.com/videos/6955518/1-person-adult-african-african-american-girl-6955518.jpeg?auto=compress&w=1260&h=750&dpr=1",
    videoAlt: "A young woman meditating indoors, focused on relaxation and peace",
  },
  {
    name: "Elena V.",
    location: "Boulder, CO",
    story: "Left my massage laughing with the practitioner — best hour of my week.",
    tone: "linear-gradient(135deg, #ededed, #dcdcdc)",
    video: "https://videos.pexels.com/video-files/34546946/14637786_1440_2564_30fps.mp4",
    poster:
      "https://images.pexels.com/videos/34546946/pexels-photo-34546946.jpeg?auto=compress&w=1260&h=750&dpr=1",
    videoAlt: "A young woman enjoying a peaceful moment in the summer sun outdoors",
  },
];

/**
 * What customers told the team in person (word of mouth) about finding studios on Zennly.
 * Wording is tidied from what they said; ratings are as they gave them.
 */
export const platformReviews = [
  {
    reviewerName: "Sarmila",
    tone: "#b0607a",
    rating: 5,
    headline: "From spa to lashes, all in one place",
    body: "Zennly helped me find different studios in one place. It saved me time and let me explore options for spa and lashes.",
  },
  {
    reviewerName: "Pranav",
    tone: "#5d7052",
    rating: 4,
    headline: "Found a time that actually worked",
    body: "With Zennly I could find and book different slots without going to different websites. One single place helped me.",
  },
  {
    reviewerName: "Aannya",
    tone: "#8a6bb0",
    rating: 4.5,
    headline: "So easy to book for the people I love",
    body: "I was wondering if there was any place where I could book for my loved one. Then I found Zennly, which helped me book and surprise them.",
  },
  {
    reviewerName: "Bibek",
    tone: "#c07a3e",
    rating: 5,
    headline: "Great places near me, no asking around",
    body: "I tried asking people about a spa or salon nearby. Then I got lucky and found Zennly, and it helped me find one near me, all in one place.",
  },
];
