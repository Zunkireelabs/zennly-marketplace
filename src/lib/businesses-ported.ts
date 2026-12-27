/**
 * /businesses pages that now render from Next routes under src/app/(marketing-*)/ instead of the
 * static HTML mirror in public/businesses/. src/proxy.ts lets these through untouched (no mirror
 * rewrite). The old mirror file is left in place as the rollback: delete the entry here and the
 * mirror serves the page again.
 *
 * Paths have no trailing slash. Adding a ported page = one line here + its route folder.
 */
export const BUSINESSES_PORTED_PATHS: ReadonlySet<string> = new Set([
  "/businesses",
  "/businesses/about",
  "/businesses/case-studies",
  "/businesses/case-study",
  "/businesses/compare",
  "/businesses/contact",
  "/businesses/cookie-policy",
  "/businesses/daily-close-checklist",
  "/businesses/demo",
  "/businesses/faq",
  "/businesses/features",
  "/businesses/global",
  "/businesses/glossary",
  "/businesses/nepal",
  "/businesses/press",
  "/businesses/pricing",
  "/businesses/privacy-policy",
  "/businesses/solutions",
  "/businesses/compare/gym-software-nepal",
  "/businesses/compare/spa-salon-software-nepal",
  "/businesses/features/ai-assistant",
  "/businesses/features/booking",
  "/businesses/features/campaigns",
  "/businesses/features/discount-management",
  "/businesses/features/memberships",
  "/businesses/features/operational-visibility",
  "/businesses/features/outreach",
  "/businesses/features/packages",
  "/businesses/features/payment-tracking",
  "/businesses/features/payroll",
  "/businesses/features/reports",
  "/businesses/features/role-based-access",
  "/businesses/features/staff-management",
  "/businesses/features/vouchers",
  "/businesses/nepal/bhaktapur",
  "/businesses/nepal/biratnagar",
  "/businesses/nepal/chitwan",
  "/businesses/nepal/kathmandu",
  "/businesses/nepal/lalitpur",
  "/businesses/nepal/pokhara",
  "/businesses/solutions/barbershop",
  "/businesses/solutions/beauty-clinic",
  "/businesses/solutions/bridal-makeup",
  "/businesses/solutions/cleaning",
  "/businesses/solutions/fitness",
  "/businesses/solutions/physiotherapy",
  "/businesses/solutions/salon",
  "/businesses/solutions/spa",
  "/businesses/solutions/tattoo",
  "/businesses/terms-of-service",
  "/businesses/compare/zennly-vs-fresha",
  "/businesses/compare/zennly-vs-chairlyo",
]);

export function isPortedBusinessesPath(pathname: string): boolean {
  const path = pathname.replace(/\/$/, "");
  // Blogs are JSON files rendered by Next (src/content/business-blog/), so every slug is a Next route.
  return BUSINESSES_PORTED_PATHS.has(path) || /^\/businesses\/blog(\/[a-z0-9-]+)?$/.test(path);
}
