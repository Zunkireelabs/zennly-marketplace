import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";

// bookX's old booking links, https://zennly.io/go/<bookX org slug>, forward to that studio's marketplace page.
// The bookX org slug is Provider.engineProviderId, not the provider's own slug.
// Lives outside any loading.tsx on purpose: under one, redirect() streams as a 200 meta refresh, not a 307 (ZMKT-62).
const BOOKX_SLUG = /^[a-z0-9-]{1,64}$/;

export default async function Go({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  // Checked before the query so junk never reaches the database.
  if (!BOOKX_SLUG.test(slug) || !prisma) notFound();
  const row = await prisma.provider.findUnique({ where: { engineProviderId: slug }, select: { slug: true } });
  if (!row) notFound();
  redirect(`/providers/${row.slug}`);
}
