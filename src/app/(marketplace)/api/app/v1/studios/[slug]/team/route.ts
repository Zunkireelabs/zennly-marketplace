import type { NextRequest } from "next/server";
import { z } from "zod";
import { appRead, slugInput } from "@/lib/app/respond";
import { appTeam } from "@/lib/app/studios";
import { MAX_PICKS } from "@/lib/booking/booking-route";

const id = z.string().min(1).max(64);
const input = z.object({
  slug: slugInput,
  branch: id,
  services: z.array(id).min(1).max(MAX_PICKS).refine((all) => new Set(all).size === all.length),
});

/** ZAPP-11: the professionals who can do each chosen service at a branch. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const q = request.nextUrl.searchParams;
  const raw = { slug: (await params).slug, branch: q.get("branch"), services: q.getAll("service") };
  return appRead(request.headers, "team", input, raw, (v) => appTeam(v.slug, v.branch, v.services));
}
