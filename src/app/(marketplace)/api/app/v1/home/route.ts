import { z } from "zod";
import { appRead } from "@/lib/app/respond";
import { appHome } from "@/lib/app/studios";

export const dynamic = "force-dynamic";

/** ZAPP-11: the app's home screen. */
export function GET() {
  return appRead("home", z.null(), null, async () => ({ ok: true, data: await appHome() }));
}
