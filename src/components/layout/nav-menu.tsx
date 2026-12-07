"use client";

import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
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

type NavUser = NonNullable<ReturnType<typeof useAuth>["user"]>;

export function accountLabel(user: NavUser): string {
  if (user.name) return user.name;
  if (user.email) return maskTarget("email", user.email);
  if (user.phone) return maskTarget("phone", user.phone);
  return "Your account";
}

/** The Menu button's two bars, which cross into an X while the menu is open. */
export function MenuBars({ open, bar }: { open: boolean; bar: string }) {
  return (
    <span className="flex flex-col gap-[3px]" aria-hidden>
      <span
        className={`h-[1.5px] w-4 ${bar} transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open ? "translate-y-[4.5px] rotate-45" : ""
        }`}
      />
      <span
        className={`h-[1.5px] w-4 ${bar} transition-transform duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          open ? "-translate-y-[4.5px] -rotate-45" : ""
        }`}
      />
    </span>
  );
}

/**
 * The site menu panel, shared by the site nav and the studio page's phone header so both open the
 * same links. `rowHasAccount`: the site nav row already shows For Businesses / Log in / the account
 * menu from `sm`, so the panel hides those there; the studio header has none of them, so it always
 * shows them. Position it with `className` (it is absolutely placed against its header row).
 */
export function NavMenuPanel({
  open,
  onClose,
  rowHasAccount,
  className,
}: {
  open: boolean;
  onClose: () => void;
  rowHasAccount: boolean;
  className: string;
}) {
  const { user, ready, openLogin, signOut } = useAuth();
  const reduceMotion = useReducedMotion();
  const providersHref = MARKETING_SITE_HOME;
  // Items the site nav row shows from `sm` are hidden there in the panel; elsewhere always shown.
  const rowOnly = rowHasAccount ? "sm:hidden" : "";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          id="nav-menu-panel"
          role="menu"
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
          transition={{ duration: 0.2, ease: EASE_STANDARD }}
          className={`absolute flex w-56 flex-col gap-1 rounded-[var(--radius-md)] border border-border bg-card p-2 shadow-[var(--shadow-modal)] ${className}`}
        >
          {MENU_LINKS.map((link) => (
            <Link key={link.label} href={link.href} onClick={onClose} className={MENU_ITEM} role="menuitem">
              {link.label}
            </Link>
          ))}

          <div className="my-1 h-px bg-border" />
          <div className={`my-1 h-px bg-border ${rowOnly}`} />

          <Link href={providersHref} onClick={onClose} className={`${MENU_ITEM} ${rowOnly}`} role="menuitem">
            For Businesses
          </Link>
          {ready && !user && (
            <button
              type="button"
              onClick={() => {
                onClose();
                openLogin();
              }}
              className={`${MENU_ITEM} ${rowOnly}`}
              role="menuitem"
            >
              Log in
            </button>
          )}
          {ready && user && (
            <div className={`flex flex-col gap-1 ${rowOnly}`}>
              <p className="truncate px-3 pt-1 text-xs text-muted-foreground">{accountLabel(user)}</p>
              <Link href="/account" role="menuitem" onClick={onClose} className={MENU_ITEM}>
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
                  onClose();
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
            onClick={onClose}
            className="mt-1 rounded-[var(--radius-sm)] bg-primary px-3 py-2 text-center text-sm font-semibold text-primary-foreground transition-colors duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-primary-hover"
            role="menuitem"
          >
            Explore studios
          </Link>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
