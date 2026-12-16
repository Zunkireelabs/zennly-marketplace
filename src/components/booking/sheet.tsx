"use client";

import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "@/components/provider/icons";

// True while the popstate on its way is one we asked for, not the customer pressing Back.
let ownBack = false;

/** Leaving a sheet's history entry must not undo what was chosen in it: put that URL back on the step. */
function keepUrl(url: string, at: { url: string }) {
  at.url = url;
  if (new URL(url).pathname === window.location.pathname && url !== window.location.href) window.history.replaceState(null, "", url);
}

/**
 * ZMKT-92: each open view of a sheet owns one history entry, so the phone's Back closes it (one view at a
 * time, like Esc) instead of leaving the step. Closing any other way takes the entry out again.
 * `depth` is the number of views open; 0 leaves history alone.
 */
function useBackCloses(depth: number, onBack: () => void, nodeRef: React.RefObject<HTMLElement | null>) {
  const pushed = useRef(0);
  const at = useRef({ path: "", url: "" });
  const backRef = useRef(onBack);

  const pop = (entries: number) => {
    const url = window.location.href;
    ownBack = true;
    window.addEventListener(
      "popstate",
      () => {
        ownBack = false;
        // Out of this tick, so Next's own popstate handling is done first.
        setTimeout(() => keepUrl(url, at.current));
      },
      { once: true }
    );
    pushed.current -= entries;
    window.history.go(-entries);
  };

  useEffect(() => {
    backRef.current = onBack;
    if (!depth) return;
    if (!pushed.current) at.current.path = window.location.pathname;
    while (pushed.current < depth) {
      window.history.pushState(null, "");
      pushed.current++;
    }
    if (pushed.current > depth) pop(pushed.current - depth);
    // A tick later: on Back, Next's popstate listener can run first and re-render us on the step's old URL.
    setTimeout(() => (at.current.url = window.location.href));
  });

  useEffect(() => {
    const node = nodeRef.current;
    const where = at.current;
    const onPop = () => {
      if (ownBack || !pushed.current) return;
      pushed.current--;
      const url = where.url;
      setTimeout(() => keepUrl(url, where));
      backRef.current();
    };
    // Chrome calls window's popstate listeners in the order added, capture or not: don't count on running before Next.
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      // Still on screen: React's dev double-run. Another path: a navigation already replaced our entry.
      if (!node?.isConnected && pushed.current && window.location.pathname === where.path) pop(pushed.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * The booking pages' one dialog: a bottom sheet on a phone, a centred card from `sm` up. Tab stays inside,
 * Esc and the backdrop close it, and focus goes back to what opened it.
 */
export function Sheet({
  label,
  closeLabel = "Close",
  onClose,
  className,
  backDepth = 0,
  children,
}: {
  label: string;
  closeLabel?: string;
  onClose: () => void;
  /** The panel's padding and spacing. */
  className: string;
  /** Views open in this sheet, for sheets the phone's Back should close. 0: Back is left alone. */
  backDepth?: number;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // The latest onClose, without making the focus handling below start over on every render.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  // Read while rendering: by effect time, the autofocused close button already has the focus.
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useBackCloses(backDepth, onClose, dialogRef);
  useEffect(() => {
    const node = dialogRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab" || !dialogRef.current) return;
      // Keep Tab inside the dialog: the controls behind it are not reachable while it is open.
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>("button:not([tabindex='-1']), a[href]")];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      // A focusable title (SheetHeader `announce`) sits before the first button: Shift+Tab from it must not leave the dialog.
      const atTitle = !!active?.matches("h2[tabindex='-1']");
      if (e.shiftKey && (active === first || atTitle || !dialogRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialogRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      // Only once really gone: React's dev double-run of effects must not throw focus out of the open dialog.
      if (!node?.isConnected) opener?.focus();
    };
  }, [opener]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="presentation">
      <button type="button" aria-label={closeLabel} tabIndex={-1} onClick={onClose} className="absolute inset-0 cursor-default bg-foreground/40" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`relative flex max-h-[85dvh] w-full max-w-md flex-col overflow-y-auto rounded-t-[var(--radius-lg)] border border-border bg-card text-card-foreground shadow-[var(--shadow-floating)] sm:rounded-[var(--radius-lg)] ${className}`}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * A sheet's title with a 44px close button. `announce` moves focus to the title (and so reads it out) each time
 * it turns true or the title changes: for a sheet whose content is replaced by an answer.
 */
export function SheetHeader({ title, onClose, announce = false }: { title: string; onClose: () => void; announce?: boolean }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (announce) titleRef.current?.focus();
  }, [announce, title]);
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 ref={titleRef} tabIndex={announce ? -1 : undefined} className="min-w-0 text-xl font-semibold focus:outline-none">
        {title}
      </h2>
      <button
        type="button"
        autoFocus
        aria-label="Close"
        onClick={onClose}
        className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-full)] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <CloseIcon />
      </button>
    </div>
  );
}
