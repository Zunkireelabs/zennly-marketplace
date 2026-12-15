"use client";

import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "@/components/provider/icons";

/**
 * The booking pages' one dialog: a bottom sheet on a phone, a centred card from `sm` up. Tab stays inside,
 * Esc and the backdrop close it, and focus goes back to what opened it.
 */
export function Sheet({
  label,
  closeLabel = "Close",
  onClose,
  className,
  children,
}: {
  label: string;
  closeLabel?: string;
  onClose: () => void;
  /** The panel's padding and spacing. */
  className: string;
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
      if (e.shiftKey && (active === first || !dialogRef.current.contains(active))) {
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

/** A sheet's title with a 44px close button. */
export function SheetHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="min-w-0 text-xl font-semibold">{title}</h2>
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
