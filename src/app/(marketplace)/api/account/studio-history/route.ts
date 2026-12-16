import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/account/server";
import { isSameOriginJson, noStore } from "@/lib/supabase/api";
import { prisma } from "@/lib/prisma";
import { mergeLookupResults, type LookupResult } from "@/lib/account/studio-lookup";
import { emptyResult, lookupOne } from "@/lib/account/studio-lookup-fetch";
import { verifiedEmails } from "@/lib/account/verified-emails";

/**
 * A logged-in customer's past/upcoming bookings and membership at one or more engine-connected
 * studios — fetched server-side from book-spa's marketplace-customer-lookup Edge Function.
 * Additive, never load-bearing: any failure here (not logged in, provider not connected, no
 * verified email on file, book-spa down/slow/unknown) returns the same calm "not found" shape
 * rather than an error, so neither the studio page nor the profile page ever breaks over this.
 *
 * Two request shapes:
 *   { providerSlug: string }    single studio (the storefront page's "Your visits here" section)
 *   { providerSlugs: string[] } several studios at once (the cross-studio profile page) —
 *     fanned out in parallel server-side so the client makes one request, not N, and returns a
 *     map keyed by the SAME slugs passed in, with the same empty shape for any slug that isn't
 *     connected or that book-spa had nothing for.
 *
 * Fans out over EVERY verified email (ProfileFactor, kind:'email'), not just the current session
 * email, and merges per org — this is what keeps a customer's history intact across an email
 * change (see src/lib/account/studio-lookup.ts#mergeLookupResults for the merge rule; dedup
 * and membership-conflict handling live there; the 10-factor cap lives in verified-emails.ts). BOTH call sites
 * below fan out over factors identically — fixing only one would leave the studio page silently
 * losing history after an email change while /account kept it, a discrepancy that would read as a
 * provider-page bug and get hunted in the wrong place.
 *
 * Security model: book-spa trusts us to only ask about emails we've actually verified, so the
 * emails here come from getSessionUser() + ProfileFactor (never the request body — a
 * client-supplied email would let anyone read anyone else's booking history). Same reasoning for
 * org_slug: resolved server-side from our own providers table by the public provider slug(s) the
 * client sends, never taken from the client directly.
 */

const Body = z.union([
  z.object({ providerSlug: z.string().min(1).max(200) }),
  z.object({ providerSlugs: z.array(z.string().min(1).max(200)).min(1).max(50) }),
]);

async function lookupOrgAcrossEmails(
  orgSlug: string,
  emails: string[],
  functionsUrl: string,
  secret: string,
  context: { orgSlug: string; userId: string; via: "list" | "studio" }
): Promise<LookupResult> {
  const started = Date.now();
  const results = await Promise.all(emails.map((email) => lookupOne(orgSlug, email, functionsUrl, secret)));
  const merged = mergeLookupResults(results, context);
  // One line per lookup so "No visits yet" can be told apart from "bookX didn't answer". No emails, names or booking numbers.
  console.log(
    `[studio-history] via=${context.via} org=${orgSlug} user=${context.userId} emails=${emails.length} reachable=${results.filter((r) => r.reachable).length}/${emails.length} found=${merged.found} bookings=${merged.bookings.length} ms=${Date.now() - started}`
  );
  return merged;
}

export async function POST(request: NextRequest) {
  if (!isSameOriginJson(request)) return NextResponse.json({ ok: false }, { status: 403, headers: noStore });

  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401, headers: noStore });

  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ ok: true, data: emptyResult }, { headers: noStore });

  const functionsUrl = process.env.BOOK_SPA_FUNCTIONS_URL;
  const secret = process.env.BOOK_SPA_MARKETPLACE_SECRET;

  // Multi-studio shape: resolve every requested slug to its book-spa org slug (unconnected or
  // unknown slugs just come back empty, same as the single-studio path below), then fan out.
  if ("providerSlugs" in body.data) {
    const slugs = body.data.providerSlugs;
    const emptyMap = Object.fromEntries(slugs.map((s) => [s, emptyResult]));
    if (!prisma || !functionsUrl || !secret) return NextResponse.json({ ok: true, data: emptyMap }, { headers: noStore });

    // Unreachable by construction for an existing account — the ProfileFactor migration seeded
    // one row per confirmed signup email, and ensureProfile never runs without one — but falling
    // through to the calm empty shape here is correct even if it somehow is reached: it's the
    // exact same "nothing found" a customer with no history gets, not an error. Left as a safe
    // fallback rather than a throw on purpose; don't "fix" it into one.
    const emails = await verifiedEmails(user.id, user.email);
    if (emails.length === 0) return NextResponse.json({ ok: true, data: emptyMap }, { headers: noStore });

    const providers = await prisma.provider.findMany({
      where: { slug: { in: slugs } },
      select: { slug: true, engineProviderId: true },
    });
    const orgSlugBySlug = new Map(providers.map((p) => [p.slug, p.engineProviderId]));

    const entries = await Promise.all(
      slugs.map(async (slug) => {
        const orgSlug = orgSlugBySlug.get(slug);
        if (!orgSlug) return [slug, emptyResult] as const;
        return [slug, await lookupOrgAcrossEmails(orgSlug, emails, functionsUrl, secret, { orgSlug, userId: user.id, via: "list" })] as const;
      })
    );
    return NextResponse.json({ ok: true, data: Object.fromEntries(entries) }, { headers: noStore });
  }

  // Single-studio shape — same factor fan-out as above, just for one slug.
  if (!prisma || !functionsUrl || !secret) return NextResponse.json({ ok: true, data: emptyResult }, { headers: noStore });
  const provider = await prisma.provider.findUnique({
    where: { slug: body.data.providerSlug },
    select: { engineProviderId: true },
  });
  const orgSlug = provider?.engineProviderId;
  if (!orgSlug) return NextResponse.json({ ok: true, data: emptyResult }, { headers: noStore });

  const emails = await verifiedEmails(user.id, user.email);
  if (emails.length === 0) return NextResponse.json({ ok: true, data: emptyResult }, { headers: noStore });

  const result = await lookupOrgAcrossEmails(orgSlug, emails, functionsUrl, secret, { orgSlug, userId: user.id, via: "studio" });
  return NextResponse.json({ ok: true, data: result }, { headers: noStore });
}
