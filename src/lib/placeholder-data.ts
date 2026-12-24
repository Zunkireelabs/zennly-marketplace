/**
 * Fixed homepage copy: the promo banner, the value pillars and the business pitch. Everything here
 * is shown to real visitors, so it must be true: no invented studios, people, ratings or offers.
 */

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
    word: "Clear",
    subword: "Prices",
    description: "See what a service costs before you book.",
  },
  {
    word: "Book",
    subword: "in Seconds",
    description: "See availability and confirm without back-and-forth.",
  },
];

/**
 * Provider-acquisition pitch — structurally adapted from Fresha's "Fresha for business"
 * block (headline + subcopy + CTA, paired with a product image), own copy.
 */
export const providerPitch = {
  eyebrow: "For Businesses",
  headline: "Zennly for Business",
  subcopy:
    "Reach self-care clients who are already looking for what you offer. List your studio free — no setup fees, no long-term contracts.",
  ctaLabel: "List Your Business",
};
