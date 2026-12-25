/**
 * Fixed homepage copy: the value pillars and the business pitch. Everything here
 * is shown to real visitors, so it must be true: no invented studios, people, ratings or offers.
 */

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
