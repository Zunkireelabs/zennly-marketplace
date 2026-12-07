"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { Destination, SearchIndex } from "@/lib/home-rails";
import { SearchBar } from "@/components/search/search-bar";
import { useAuth } from "@/lib/auth/auth-provider";
import { maskTarget } from "@/lib/auth/normalize";
import { MARKETING_SITE_HOME } from "@/lib/marketing-links";

const EASE_STANDARD = [0.16, 1, 0.3, 1] as const;

// On mobile this menu is the ONLY navigation — the header's search is hidden below `sm`, so a
// customer deep in /account/* has nothing else to get back to browsing with. "Discover" and
// "Collections" both pointed at "#" and did nothing, which made that a dead end rather than a
// narrow one. Every entry here must go somewhere real; there is no /collections index route, so
// that concept lives on the homepage rails rather than as a link that lies.
const MENU_LINKS = [
  { label: "Browse studios", href: "/search" },
  { label: "Saved", href: "/saved" },
];

// Menu rows were 36px tall with a 4px gap. That is comfortable with a mouse and too small on a
// phone — below the ~44px both Apple and Android publish as the minimum touch target — and the
// row directly under "Profile" is "Log out". A tap aimed at Profile that drifts a few pixels low
// signs you out instead, which is exactly what it looked like from the server: no /account
// request at all, then a sign-out. `min-h-11` is 44px on touch; desktop keeps the compact row.
const MENU_ITEM =
  "flex min-h-11 items-center rounded-[var(--radius-sm)] px-3 text-sm text-foreground transition-colors duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-muted sm:min-h-9";

export type NavVariant = "overlay" | "solid" | "studio";

// Classes per variant. `studio` is the studio page: below lg it floats over the swipeable photo
// strip like `overlay`; from lg the hero is a photo grid inside the page width with nothing under
// the nav, so it is `solid` there. Every studio entry is the overlay value plus its lg: solid twin.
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
  studio: {
    header:
      "absolute inset-x-0 top-0 z-30 bg-transparent lg:relative lg:border-b lg:border-border lg:bg-background",
    ink: "text-white lg:text-foreground",
    edge: "border-white/40 hover:border-white lg:border-foreground/25 lg:hover:border-foreground",
    bar: "bg-white lg:bg-foreground",
    logo: "brightness-0 invert lg:brightness-100 lg:invert-0",
    avatar:
      "bg-white text-foreground hover:bg-white/85 lg:bg-primary lg:text-primary-foreground lg:hover:bg-primary-hover",
  },
} as const;

/**
 * `overlay` floats transparent with white text over the homepage hero. `solid` sits in normal
 * flow with dark text, for pages that start on the light page background. `studio` is overlay on
 * phone and tablet, solid from lg (see TONE).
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
  const { user, ready, openLogin, signOut } = useAuth();
  const reduceMotion = useReducedMotion();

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
        <Link href="/" onClick={() => setMenuOpen(false)} className="shrink-0">
          <Image
            src="/images/brand/zennly-logo.png"
            alt="Zennly"
            width={467}
            height={157}
            priority
            className={`h-7 w-auto ${tone.logo}`}
          />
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
            <span className="flex flex-col gap-[3px]">
              <span
                className={`h-[1.5px] w-4 ${bar} transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  menuOpen ? "translate-y-[4.5px] rotate-45" : ""
                }`}
              />
              <span
                className={`h-[1.5px] w-4 ${bar} transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  menuOpen ? "-translate-y-[4.5px] -rotate-45" : ""
                }`}
              />
            </span>
          </button>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <motion.div
              id="nav-menu-panel"
              role="menu"
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
              transition={{ duration: 0.2, ease: EASE_STANDARD }}
              className="absolute right-6 top-[calc(100%+8px)] flex w-56 flex-col gap-1 rounded-[var(--radius-md)] border border-border bg-card p-2 shadow-[var(--shadow-modal)]"
            >
              {MENU_LINKS.map((link) => (
                <Link
                  key={link.label}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className={MENU_ITEM}
                  role="menuitem"
                >
                  {link.label}
                </Link>
              ))}

              <div className="my-1 h-px bg-border" />
              <div className="my-1 h-px bg-border sm:hidden" />

              <Link
                href={providersHref}
                onClick={() => setMenuOpen(false)}
                className={`${MENU_ITEM} sm:hidden`}
                role="menuitem"
              >
                For Businesses
              </Link>
              {ready && !user && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    openLogin();
                  }}
                  className={`${MENU_ITEM} sm:hidden`}
                  role="menuitem"
                >
                  Log in
                </button>
              )}
              {ready && user && (
                <div className="flex flex-col gap-1 sm:hidden">
                  <p className="truncate px-3 pt-1 text-xs text-muted-foreground">{accountLabel(user)}</p>
                  <Link
                    href="/account"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className={MENU_ITEM}
                  >
                    Profile
                  </Link>
                  {/* Log out is the one irreversible item in this menu and it sits right under
                      the one people reach for most. A rule and a margin, so a tap that lands
                      between the two hits neither rather than silently signing someone out. */}
                  <div className="my-1 h-px bg-border" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      void signOut();
                    }}
                    className={MENU_ITEM}
                  >
                    Log out
                  </button>
                </div>
              )}

              {/* Was hardcoded to /collections/restore-and-retreat — a button labelled "Explore
                  studios" that dropped you into one curated list. Goes to the real browse page. */}
              <Link
                href="/search"
                onClick={() => setMenuOpen(false)}
                className="mt-1 rounded-[var(--radius-sm)] bg-primary px-3 py-2 text-center text-sm font-semibold text-primary-foreground transition-colors duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-primary-hover"
                role="menuitem"
              >
                Explore studios
              </Link>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}

type NavUser = NonNullable<ReturnType<typeof useAuth>["user"]>;

function accountLabel(user: NavUser): string {
  if (user.name) return user.name;
  if (user.email) return maskTarget("email", user.email);
  if (user.phone) return maskTarget("phone", user.phone);
  return "Your account";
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
