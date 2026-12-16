import "server-only";
import { prisma } from "@/lib/prisma";

const MAX_FACTORS = 10;

/** Every verified email for this user, session email first (so it wins membership ties in
 * mergeLookupResults), then other verified factors oldest-first, deduped, capped at MAX_FACTORS —
 * bounding the slugs × emails product, same reasoning as studio-history's 50-slug cap: so it's
 * bounded, not because anyone will reach it. */
export async function verifiedEmails(userId: string, sessionEmail: string | undefined): Promise<string[]> {
  if (!prisma) return sessionEmail ? [sessionEmail] : [];
  const factors = await prisma.profileFactor.findMany({
    where: { userId, kind: "email" },
    orderBy: { verifiedAt: "asc" },
    select: { value: true },
  });
  const ordered = sessionEmail ? [sessionEmail, ...factors.map((f) => f.value)] : factors.map((f) => f.value);
  return Array.from(new Set(ordered)).slice(0, MAX_FACTORS);
}
