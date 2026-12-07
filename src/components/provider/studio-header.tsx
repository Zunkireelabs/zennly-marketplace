"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MenuBars, NavMenuPanel } from "@/components/layout/nav-menu";
import { hasInSiteHistory } from "@/lib/navigation/in-site-history";
import { ChevronLeftIcon } from "./icons";
import { HEADER_ACTIVE_ATTR, HEADER_OFFSET_VAR, STUDIO_HEADER_H } from "./studio-header-offset";

const DESKTOP = "(min-width: 1024px)";

/**
 * The studio page's header on phone and tablet (below lg; the site nav takes over from lg).
 * It shows until the page has scrolled past half the photo; past that it slides away on scroll
 * down and comes back on any scroll up. The sticky photo and the tab bar follow it through
 * --studio-header-offset, with the same 250ms transition (none with reduced motion).
 */
export function StudioHeader({ name }: { name: string }) {
  const router = useRouter();
  const [shown, setShown] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const desktop = window.matchMedia(DESKTOP);
    let lastY = window.scrollY;
    let frame = 0;
    let current = true;

    const publish = (next: boolean) => {
      current = next;
      setShown(next);
      if (!next) setMenuOpen(false);
      root.style.setProperty(HEADER_OFFSET_VAR, next && !desktop.matches ? `${STUDIO_HEADER_H}px` : "0px");
      if (desktop.matches) delete root.dataset[HEADER_ACTIVE_ATTR];
      else root.dataset[HEADER_ACTIVE_ATTR] = "1";
    };

    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const photo = document.querySelector<HTMLElement>("[data-studio-photo]");
      const threshold = (photo?.offsetHeight ?? 0) / 2;
      let next = current;
      if (y <= threshold) next = true;
      else if (y > lastY) next = false;
      else if (y < lastY) next = true;
      lastY = y;
      if (next !== current) publish(next);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onMedia = () => publish(current);

    publish(true);
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    desktop.addEventListener("change", onMedia);
    return () => {
      window.removeEventListener("scroll", onScroll);
      desktop.removeEventListener("change", onMedia);
      if (frame) cancelAnimationFrame(frame);
      root.style.removeProperty(HEADER_OFFSET_VAR);
      delete root.dataset[HEADER_ACTIVE_ATTR];
    };
  }, []);

  const back = () => {
    if (hasInSiteHistory()) router.back();
    else router.push("/search");
  };

  return (
    <header
      data-studio-header={shown ? "shown" : "hidden"}
      className={`sticky top-0 z-30 h-[60px] border-b border-border bg-white transition-transform duration-[250ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none lg:hidden ${
        shown ? "translate-y-0" : "-translate-y-full"
      }`}
    >
      <div className="relative flex h-full items-center gap-1 px-2">
        <button
          type="button"
          onClick={back}
          aria-label="Back"
          className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-full)] text-foreground transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ChevronLeftIcon width={22} height={22} />
        </button>
        <p className="min-w-0 flex-1 truncate text-base font-medium text-foreground">{name}</p>
        <button
          type="button"
          aria-label="Menu"
          aria-expanded={menuOpen}
          aria-controls="nav-menu-panel"
          onClick={() => setMenuOpen((open) => !open)}
          className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-full)] transition-colors duration-150 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <MenuBars open={menuOpen} bar="bg-foreground" />
        </button>
        <NavMenuPanel
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          rowHasAccount={false}
          className="right-2 top-[calc(100%+8px)]"
        />
      </div>
    </header>
  );
}
