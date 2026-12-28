import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { limited } from "@/lib/otp-store";
import { appApiOn } from "@/lib/supabase/app-call";
import { noStore, ok } from "@/lib/supabase/api";
import type { AppResult } from "./studios";

export const slugInput = z.string().max(100).regex(/^[a-z0-9-]+$/);

export const refuse = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

// ZAPP-13: one shared count per address for the six public reads. A generous busy booking makes about 60 a minute, and
// many phones can share an address.
const CALLS_PER_MINUTE = 300;

/** The refusal for a public read that is switched off or over the limit; null to go on. */
export function refusePublicRead(headers: Headers) {
  if (!appApiOn()) return refuse("APP_API_OFF", 403);
  // The last entry is the one our proxy (Traefik) wrote; choose again if Cloudflare comes in front (OPS-245).
  const address = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  if (!address) console.warn("[app-api] no caller address, call not limited");
  else if (limited(`app-read:${address}`, CALLS_PER_MINUTE, 60_000)) return refuse("RATE_LIMITED", 429);
  return null;
}

/** The app's public reads: no sign-in, refused as above, bad input is 400, a failure is 503. */
export async function appRead<I, T>(headers: Headers, name: string, input: z.ZodType<I>, raw: unknown, read: (value: I) => Promise<AppResult<T>>) {
  const refused = refusePublicRead(headers);
  if (refused) return refused;
  const parsed = input.safeParse(raw);
  if (!parsed.success) return refuse("INVALID_REQUEST", 400);
  try {
    const result = await read(parsed.data);
    return result.ok ? ok(result.data) : refuse(result.code, result.status);
  } catch (error) {
    console.error(`[app-api] ${name} failed`, error);
    return refuse("UNAVAILABLE", 503);
  }
}
