import { NextResponse, type NextRequest } from "next/server";
import { noStore, ok } from "@/lib/supabase/api";
import { appAuth } from "@/lib/supabase/app-call";
import { createSupabaseServer } from "@/lib/supabase/server";
import { getAuthUser } from "@/lib/account/server";

/**
 * The signed-in user, or null. Validated against the auth server, not just decoded from the
 * cookie. Also what book-spa's booking prefill reads through the same-origin proxy — the fields
 * returned here are a deliberate hand-written allow-list in getAuthUser/toAuthUser, never a raw
 * spread of the profiles row.
 *
 * ZAPP-9: the app gets 401 instead of null, so it knows to refresh its token.
 */
export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  if (user) return ok(await getAuthUser(user));
  if (appAuth(request.headers).kind !== "none") return NextResponse.json({ ok: false }, { status: 401, headers: noStore });
  return ok(null);
}
