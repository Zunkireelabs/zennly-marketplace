import type { AuthAdapter, AuthResult, AuthUser, CodeTarget } from "./types";

/**
 * Real adapter (Phase 2). It never touches tokens: the session lives in an httpOnly cookie managed
 * by our own /api/auth routes (see src/lib/supabase), and this file only calls those routes and
 * caches the current user for the UI. Email code and Google only; phone arrives with an SMS provider.
 */

const unavailable = <T = never>(message = "Sign in isn't available right now."): AuthResult<T> => ({
  ok: false,
  error: { code: "unavailable", message },
});

async function post<T>(path: string, body: unknown): Promise<AuthResult<T>> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
    });
    const json = (await res.json()) as AuthResult<T>;
    return json && typeof json.ok === "boolean" ? json : unavailable();
  } catch {
    return unavailable("Check your connection and try again.");
  }
}

// A stalled /api/auth/me must not leave `ready` false forever (blank /account, hidden "Log in").
const SESSION_CHECK_TIMEOUT_MS = 8000;

export function createSupabaseAdapter(): AuthAdapter {
  let user: AuthUser | null = null;
  // True once the first session check has settled, however it ended. Never goes back to false.
  let checked = false;
  // Bumped by every set(), so a slow answer can tell that a newer sign-in, sign-out or check landed first.
  let gen = 0;
  const listeners = new Set<() => void>();
  // User and `checked` change before any listener runs, so a subscriber never sees ready with a stale user.
  const set = (next: AuthUser | null) => {
    user = next;
    checked = true;
    gen++;
    listeners.forEach((l) => l());
  };

  const fetchMe = async (signal?: AbortSignal) => {
    const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", signal });
    return (await res.json()) as AuthResult<AuthUser | null>;
  };

  const refresh = async () => {
    const signal = AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS);
    try {
      const json = await fetchMe(signal);
      set(json.ok ? json.data : null);
    } catch {
      // Offline or server error: keep whatever user we have (null on first load); the cookie is untouched.
      set(user);
      // Timed out, not failed: a slow connection may still answer, so ask once more with no deadline.
      if (signal.aborted) {
        const seen = gen;
        fetchMe().then(
          (json) => json.ok && json.data && gen === seen && set(json.data),
          () => {},
        );
      }
    }
  };
  if (typeof window !== "undefined") {
    void refresh();
    // Back/forward cache restores a page without re-running scripts; re-check the session then.
    window.addEventListener("pageshow", (e) => e.persisted && void refresh());
  }

  return {
    name: "supabase",
    // UI only for now: the Phone tab shows, but submitting says it isn't available until an SMS
    // provider is set up (see signInWithPhone below).
    supportsPhone: true,
    // Depends on project-level GoTrue config, which does NOT travel with a database migration
    // or restore — a moved project comes back on the platform defaults and starts sending
    // links again while this still asks for a code. Two things have to hold:
    //   1. custom SMTP configured (Supabase locks template editing behind it), and
    //   2. the Magic Link template rendering {{ .Token }}, not {{ .ConfirmationURL }}
    // Both are set up on this project via Resend. If sign-in emails ever arrive as links,
    // check those before touching code here.
    //
    // The digit count must also match Auth → Sign In/Providers → Email → OTP length, which
    // the client validates strictly (normalize.ts).
    emailMethod: "code",
    refresh,

    signInWithPhone: async () => unavailable("Phone sign in isn't available yet. Use email or Google."),

    signInWithEmail: (email) =>
      post<CodeTarget>("/api/auth/email", { email, next: window.location.pathname + window.location.search }),

    async verifyCode(target, code) {
      if (target.kind !== "email") return unavailable();
      const result = await post<AuthUser>("/api/auth/verify", { email: target.value, code });
      if (result.ok) set(result.data);
      return result;
    },

    // Full-page redirect to Google and back to /auth/callback; the promise never settles because
    // the page is leaving.
    signInWithGoogle() {
      const next = window.location.pathname + window.location.search;
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- server route, not a page
      window.location.assign(`/api/auth/google?next=${encodeURIComponent(next)}`);
      return new Promise<never>(() => {});
    },

    async signOut() {
      await post("/api/auth/signout", {});
      set(null);
    },

    getUser: () => user,
    isReady: () => checked,

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
