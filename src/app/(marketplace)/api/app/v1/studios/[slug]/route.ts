import type { NextRequest } from "next/server";
import { appRead, slugInput } from "@/lib/app/respond";
import { appStudio } from "@/lib/app/studios";

/** ZAPP-11: one studio's screen. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  return appRead(request.headers, "studio", slugInput, (await params).slug, appStudio);
}
