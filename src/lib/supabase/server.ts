import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { appApiOn, appAuth } from "./app-call";
import { SESSION_COOKIE_OPTIONS, supabaseConfig } from "./config";

/** A per-request Supabase client for route handlers and server components. Null if not configured. */
export async function createSupabaseServer() {
  const config = supabaseConfig();
  if (!config) return null;
  const auth = appAuth(await headers());
  // ZAPP-9: an app call never reads or writes cookies, and carries its token only when the switch is on.
  if (auth.kind !== "none") {
    return createServerClient(config.url, config.key, {
      cookies: { getAll: () => [], setAll() {} },
      global: { headers: appApiOn() && auth.kind === "bearer" ? { Authorization: `Bearer ${auth.token}` } : {} },
    });
  }
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          for (const { name, value, options } of list) {
            store.set(name, value, { ...options, ...SESSION_COOKIE_OPTIONS });
          }
        } catch {
          // Called from a server component, where cookies are read-only. proxy.ts refreshes them.
        }
      },
    },
  });
}
