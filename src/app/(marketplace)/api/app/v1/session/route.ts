import { NextResponse, type NextRequest } from "next/server";
import { ensureProfile, getAuthUser, getSessionUser } from "@/lib/account/server";
import { isSameOrigin, noStore, ok } from "@/lib/supabase/api";
import { appApiOn } from "@/lib/supabase/app-call";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status, headers: noStore });

/**
 * ZAPP-14: the app calls this after sign-in. It signs in with the account system directly, so it passes neither place
 * the website creates the profile (auth/verify, auth/callback). Safe to call again. Answers the user as auth/me does.
 */
export async function POST(request: NextRequest) {
  if (!appApiOn()) return fail("APP_API_OFF", 403);
  if (!isSameOrigin(request)) return fail("BAD_ORIGIN", 403);
  try {
    const user = await getSessionUser();
    if (!user) return fail("SIGNED_OUT", 401);
    await ensureProfile(user);
    return ok(await getAuthUser(user));
  } catch (error) {
    console.error("[app-api] session failed", error);
    return fail("UNAVAILABLE", 503);
  }
}
