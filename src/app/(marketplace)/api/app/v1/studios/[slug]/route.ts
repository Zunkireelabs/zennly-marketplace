import type { NextRequest } from "next/server";
import { appRead, slugInput } from "@/lib/app/respond";
import { appStudio } from "@/lib/app/studios";

/** ZAPP-11: one studio's screen. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  return appRead("studio", slugInput, (await params).slug, appStudio);
}
