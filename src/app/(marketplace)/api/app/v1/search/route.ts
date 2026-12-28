import type { NextRequest } from "next/server";
import { z } from "zod";
import { appRead } from "@/lib/app/respond";
import { appSearch } from "@/lib/app/studios";
import { serviceKinds } from "@/lib/areas";

const input = z.object({
  where: z.string().max(100).default(""),
  what: z.string().max(100).default(""),
  openNow: z.enum(["true", "false"]).default("false"),
  treatment: z.enum(serviceKinds.map((k) => k.slug)).optional(),
  // Off by default: branches cost one bookX read each, too many while someone types.
  branches: z.enum(["true", "false"]).default("false"),
  // ZAPP-61: the map filters on services, so it asks for all of them when nothing is typed or picked.
  services: z.enum(["all"]).optional(),
});

/** ZAPP-11: studios matching where and what, over bookX's live services. */
export function GET(request: NextRequest) {
  return appRead(request.headers, "search", input, Object.fromEntries(request.nextUrl.searchParams), async (q) => ({
    ok: true,
    data: await appSearch({ ...q, openNow: q.openNow === "true", branches: q.branches === "true", allServices: q.services === "all" }),
  }));
}
