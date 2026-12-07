"use client";

import { useCallback, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { toast, type ToasterProps } from "sonner";
import { track } from "@/lib/analytics/track";
import { useAuth } from "@/lib/auth/auth-provider";
import { auth } from "@/lib/auth";
import { setSavedRemote } from "./remote";
import { savedStore } from "./store";

/** All saved entries, newest first. Empty on the server and during hydration. */
export function useSavedEntries() {
  return useSyncExternalStore(savedStore.subscribe, savedStore.getSnapshot, savedStore.getServerSnapshot);
}

/**
 * Save state and toggle for one studio. Saving never requires login; the first save while signed
 * out shows a sign-in nudge, which the visitor can ignore. `toastPosition`, read at click time,
 * lets a caller move its toasts (the studio page's phone layout puts them at the bottom).
 */
export function useSaved(slug: string, name: string, toastPosition?: () => ToasterProps["position"]) {
  const entries = useSavedEntries();
  const { user, openLogin } = useAuth();
  const router = useRouter();
  const saved = entries.some((e) => e.slug === slug);

  const toggle = useCallback(() => {
    const next = savedStore.toggle(slug);
    if (next === null) return;
    if (user && auth.name === "supabase") void setSavedRemote(slug, next);
    track(next ? "studio_saved" : "studio_unsaved", { slug });
    const position = toastPosition?.();
    if (!next) {
      toast(`Removed ${name} from saved`, { position });
      return;
    }
    toast(`Saved ${name}`, {
      position,
      description: user ? undefined : "Log in to keep your saved studios across devices.",
      action: user
        ? { label: "View saved", onClick: () => router.push("/saved") }
        : { label: "Log in", onClick: () => openLogin("save") },
    });
  }, [slug, name, user, openLogin, router, toastPosition]);

  return { saved, toggle };
}
