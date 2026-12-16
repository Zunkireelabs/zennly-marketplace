"use client";

import { useEffect, useState } from "react";

/**
 * "Log in" while signed out, "My account" once signed in. Both go to /account, which asks a signed-out visitor to
 * log in and returns to their account after. The blog pages sit in a different layout from the marketplace, so the
 * marketplace's log-in pop-up is not available here; this reads the same session the marketplace does.
 */
export function BlogAccountLink({ className }: { className?: string }) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/auth/me", { credentials: "same-origin" })
      .then((r) => r.json())
      .then((j) => live && setSignedIn(Boolean(j?.data)))
      .catch(() => live && setSignedIn(false));
    return () => {
      live = false;
    };
  }, []);

  return (
    // eslint-disable-next-line @next/next/no-html-link-for-pages -- /account is in the marketplace layout, a full page load is intended
    <a href="/account" className={className}>
      {signedIn ? "My account" : "Log in"}
    </a>
  );
}
