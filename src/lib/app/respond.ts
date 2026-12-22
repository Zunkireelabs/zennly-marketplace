import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { appApiOn } from "@/lib/supabase/app-call";
import { noStore, ok } from "@/lib/supabase/api";
import type { AppResult } from "./studios";

export const slugInput = z.string().max(100).regex(/^[a-z0-9-]+$/);

export const refuse = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

/** The app's public reads: no sign-in, off unless APP_API_ENABLED is "on", bad input is 400, a failure is 503. */
export async function appRead<I, T>(name: string, input: z.ZodType<I>, raw: unknown, read: (value: I) => Promise<AppResult<T>>) {
  if (!appApiOn()) return refuse("APP_API_OFF", 403);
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
