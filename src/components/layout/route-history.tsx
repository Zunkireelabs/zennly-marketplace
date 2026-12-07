"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { IN_SITE_HISTORY_KEY } from "@/lib/navigation/in-site-history";

/**
 * Remembers (in sessionStorage) that the visitor has changed page inside the marketplace, so a
 * Back button can use the browser history instead of sending them to /search. The flag is set on
 * the first client-side route change. A fresh arrival from another site (a search result, a shared
 * link) clears it, so Back never takes someone off Zennly; a reload or history step keeps it.
 */
export function RouteHistory() {
  const pathname = usePathname();
  const first = useRef<string | null>(null);

  useEffect(() => {
    try {
      const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const fromElsewhere = !document.referrer || new URL(document.referrer).origin !== window.location.origin;
      if (entry?.type === "navigate" && fromElsewhere) sessionStorage.removeItem(IN_SITE_HISTORY_KEY);
    } catch {
      // sessionStorage can be unavailable (private mode); Back then falls back to /search.
    }
  }, []);

  useEffect(() => {
    if (first.current === null) {
      first.current = pathname;
      return;
    }
    if (pathname === first.current) return;
    try {
      sessionStorage.setItem(IN_SITE_HISTORY_KEY, "1");
    } catch {
      // See above.
    }
  }, [pathname]);

  return null;
}
