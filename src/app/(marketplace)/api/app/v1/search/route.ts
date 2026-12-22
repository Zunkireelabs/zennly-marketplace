import type { NextRequest } from "next/server";
import { z } from "zod";
import { appRead } from "@/lib/app/respond";
import { appSearch } from "@/lib/app/studios";

const input = z.object({
  where: z.string().max(100).default(""),
  what: z.string().max(100).default(""),
  openNow: z.enum(["true", "false"]).default("false"),
});

/** ZAPP-11: studios matching where and what, over bookX's live services. */
export function GET(request: NextRequest) {
  return appRead("search", input, Object.fromEntries(request.nextUrl.searchParams), async (q) => ({
    ok: true,
    data: await appSearch({ ...q, openNow: q.openNow === "true" }),
  }));
}
