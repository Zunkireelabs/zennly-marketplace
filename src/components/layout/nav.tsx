"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SantaCap } from "@/components/festive/santa-cap";
import type { Destination, SearchIndex } from "@/lib/home-rails";
import { SearchBar } from "@/components/search/search-bar";
import { useAuth } from "@/lib/auth/auth-provider";
import { accountLabel, MenuBars, NavMenuPanel } from "@/components/layout/nav-menu";
import { MARKETING_SITE_HOME } from "@/lib/marketing-links";

export type NavVariant = "overlay" | "solid";

const TONE = {
  overlay: {
    header: "absolute inset-x-0 top-0 z-30 bg-transparent",
    ink: "text-white",
    edge: "border-white/40 hover:border-white",
    bar: "bg-white",
    // On the dark hero the green logo disappears — flatten it to white.
    logo: "brightness-0 invert",
    avatar: "bg-white text-foreground hover:bg-white/85",
  },
  solid: {
    header: "relative z-30 border-b border-border bg-background",
    ink: "text-foreground",
    edge: "border-foreground/25 hover:border-foreground",
    bar: "bg-foreground",
    logo: "",
    avatar: "bg-primary text-primary-foreground hover:bg-primary-hover",
  },
} as const;

/**
 * `overlay` floats transparent with white text over the homepage hero. `solid` sits in normal
 * flow with dark text, for pages that start on the light page background.
 */
export function Nav({
  variant = "overlay",
  search,
}: {
  variant?: NavVariant;
  /** Shows the shared search bar inside the nav row — inner pages only. Needs the search data. */
  search?: { destinations: Destination[]; searchIndex: SearchIndex };
}) {
  const tone = TONE[variant];
  const providersHref = MARKETING_SITE_HOME;
  const { ink, edge, bar } = tone;
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    // Absolute + transparent — floats over the hero video instead of sitting in normal
    // document flow, so the footage shows through behind it. Text/borders are light (white)
    // for legibility against the photo; the hero's own top scrim (see hero.tsx) exists
    // specifically to keep this readable.
    <header className={tone.header}>
      {/* With the search box showing (md and up) the row is 88px around a 56px box: 16px above and
          below it. Before, a 61px box sat in a 64px row and looked glued to the top edge. Without
          search (homepage, and below md where the box is hidden) the row stays 64px. */}
      <div
        className={`relative mx-auto flex h-16 max-w-7xl items-center justify-between px-6 ${
          search ? "md:h-[88px]" : ""
        }`}
      >
        <Link href="/" onClick={() => setMenuOpen(false)} className="relative shrink-0">
          <Image
            src="/images/brand/zennly-logo.png"
            alt="Zennly"
            width={467}
            height={157}
            priority
            className={`h-7 w-auto ${tone.logo}`}
          />
          <SantaCap />
        </Link>

        {search && <SearchBar variant="nav" destinations={search.destinations} searchIndex={search.searchIndex} />}

        <div className="flex shrink-0 items-center gap-3">
          <AccountControl ink={ink} avatar={tone.avatar} />
          <Link
            href={providersHref}
            className={`hidden whitespace-nowrap rounded-[var(--radius-full)] border px-4 py-2 font-mono text-sm font-medium transition-colors duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] sm:inline-block ${ink} ${edge}`}
          >
            For Businesses
          </Link>
          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="nav-menu-panel"
            onClick={() => setMenuOpen((open) => !open)}
            className={`flex items-center gap-2 rounded-[var(--radius-full)] border px-4 py-2 text-sm font-medium transition-colors duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${ink} ${edge}`}
          >
            Menu
            <MenuBars open={menuOpen} bar={bar} />
          </button>
        </div>

        <NavMenuPanel
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          rowHasAccount
          className="right-6 top-[calc(100%+8px)]"
        />
      </div>
    </header>
  );
}

/** "Log in" when signed out; an account menu when signed in. Desktop only (mobile uses the Menu). */
function AccountControl({ ink, avatar }: { ink: string; avatar: string }) {
  const { user, ready, openLogin, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Reserve the space until the session is known, so the row does not jump.
  if (!ready) return <span aria-hidden className="hidden h-5 w-12 sm:inline-block" />;

  if (!user) {
    return (
      <button
        type="button"
        onClick={() => openLogin()}
        className={`hidden whitespace-nowrap text-sm font-medium ${ink} sm:inline-block`}
      >
        Log in
      </button>
    );
  }

  const initial = (user.name ?? user.email ?? user.phone ?? "?").replace(/^\+/, "").charAt(0).toUpperCase();

  return (
    <div ref={wrapRef} className="relative hidden sm:block">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((o) => !o)}
        className={`relative flex size-9 items-center justify-center overflow-hidden rounded-[var(--radius-full)] text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${avatar}`}
      >
        {user.avatar ? <Image src={user.avatar} alt="" fill sizes="36px" className="object-cover" /> : initial}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] flex w-60 flex-col gap-1 rounded-[var(--radius-md)] border border-border bg-card p-2 text-foreground shadow-[var(--shadow-modal)]"
        >
          <p className="truncate px-3 pb-1 pt-1 text-xs text-muted-foreground">{accountLabel(user)}</p>
          <Link
            href="/account/profile"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors duration-150 hover:bg-muted"
          >
            Profile
          </Link>
          <Link
            href="/saved"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="rounded-[var(--radius-sm)] px-3 py-2 text-sm transition-colors duration-150 hover:bg-muted"
          >
            Saved
          </Link>
          <div className="my-1 h-px bg-border" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
            className="rounded-[var(--radius-sm)] px-3 py-2 text-left text-sm transition-colors duration-150 hover:bg-muted"
          >
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
