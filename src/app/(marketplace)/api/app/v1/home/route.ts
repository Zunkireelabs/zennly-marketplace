import type { NextRequest } from "next/server";
import { z } from "zod";
import { appRead } from "@/lib/app/respond";
import { appHome } from "@/lib/app/studios";

export const dynamic = "force-dynamic";

/** ZAPP-11: the app's home screen. */
export function GET(request: NextRequest) {
  return appRead(request.headers, "home", z.null(), null, async () => ({ ok: true, data: await appHome() }));
}
