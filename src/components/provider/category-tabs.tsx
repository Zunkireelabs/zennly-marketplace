"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { headerOffsetAfterJump } from "./studio-header-offset";

/** The first tab: the start of the list. */
export const ALL_SERVICES = "All services";

/** Put `data-category-group={name}` on each group's wrapper (heading first): the tabs find them by it. */
export const GROUP_ATTR = "data-category-group";

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A heading counts as "passed" when it is within this many px of the pinned row's bottom edge. */
const SLACK = 4;

/** Bottom edge (viewport px) of whatever is pinned above the list: the studio TabBar plus our own row. */
function pinnedBottom(bar: HTMLElement) {
  return (parseFloat(getComputedStyle(bar).top) || 0) + bar.offsetHeight;
}

/**
 * Smooth-scroll (or jump, with reduced motion) so `el`'s top lands just under the pinned bars, `gap` px
 * below them. Returns how far it scrolled.
 */
export function scrollBelowBars(el: HTMLElement, gap = 0) {
  const bar = document.querySelector<HTMLElement>("[data-category-bar]");
  // The bar's resting place: under the TabBar, plus the studio phone header when the jump brings it
  // back (any scroll up does). Its live `top` can be mid-transition, so it is not read here.
  const resting = bar ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--tabbar-h")) || 0 : 0;
  const raw = el.getBoundingClientRect().top - resting - (bar?.offsetHeight ?? 0) - gap;
  const delta = raw - headerOffsetAfterJump(raw);
  if (Math.abs(delta) < 1) return 0;
  window.scrollBy({ top: delta, behavior: reducedMotion() ? "auto" : "smooth" });
  return delta;
}

/**
 * The pill row for the Services list, shared by the studio page and the booking Services step. The list
 * always shows every service, grouped under category headings; this row only jumps and highlights:
 *  - it sticks under the studio TabBar (--tabbar-h; 0 on the booking page) while its section is on screen,
 *    and under the studio phone header too while that shows (--studio-header-offset);
 *  - the lit pill is the last group whose heading has passed the row's bottom edge ("All services" before
 *    the first), updated from a rAF-throttled scroll handler that only runs while the list is on screen;
 *  - tapping a pill scrolls that heading to just under the row, and holds the highlight on it until the
 *    scroll settles so it doesn't flicker through the groups in between.
 * The list must be the next sibling element, and `categories` the groups' order in it.
 */
export function CategoryTabs({ categories }: { categories: string[] }) {
  const [active, setActive] = useState(ALL_SERVICES);
  const wrap = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const lock = useRef<{ name: string; y: number } | null>(null); // set while we scroll, or when the target can't reach the top
  const sync = useRef<() => void>(() => {});

  // The group nearest above the pinned row's bottom edge.
  const compute = useCallback(() => {
    const bar = wrap.current;
    const list = bar?.nextElementSibling;
    if (!bar || !list) return;
    const below = pinnedBottom(bar);
    let current = ALL_SERVICES;
    for (const g of list.querySelectorAll<HTMLElement>(`[${GROUP_ATTR}]`)) {
      if (g.getBoundingClientRect().top <= below + SLACK) current = g.getAttribute(GROUP_ATTR) ?? current;
      else break;
    }
    setActive(current);
  }, []);

  // Scroll-spy, only while the list is on screen.
  useEffect(() => {
    const bar = wrap.current;
    const list = bar?.nextElementSibling;
    if (!bar || !list) return;
    let frame = 0;
    let listening = false;
    const run = () => {
      frame = 0;
      const held = lock.current;
      if (held) {
        // A target that couldn't reach the top (end of the page) stays lit until the user scrolls away from it.
        if (held.y >= 0 && Math.abs(window.scrollY - held.y) > 4) lock.current = null;
        else return;
      }
      compute();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(run);
    };
    sync.current = onScroll;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !listening) {
        listening = true;
        window.addEventListener("scroll", onScroll, { passive: true });
        onScroll();
      } else if (!entry.isIntersecting && listening) {
        listening = false;
        window.removeEventListener("scroll", onScroll);
      }
    });
    io.observe(list);
    // Descriptions expanding ("View more") or a resize move headings without a scroll.
    const ro = new ResizeObserver(onScroll);
    ro.observe(list);
    return () => {
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [compute, categories]);

  // Keep the lit pill in view inside the swipeable row (horizontal only: never moves the page).
  useEffect(() => {
    const row = rowRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !tab) return;
    row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [active]);

  const choose = (name: string) => {
    const bar = wrap.current;
    const list = bar?.nextElementSibling;
    if (!bar || !list) return;
    const target =
      name === ALL_SERVICES ? list : list.querySelector<HTMLElement>(`[${GROUP_ATTR}="${CSS.escape(name)}"]`);
    if (!(target instanceof HTMLElement)) return;
    setActive(name);
    // "All services" stops a little short of the first heading, so the heading hasn't yet passed the row.
    const delta = scrollBelowBars(target, name === ALL_SERVICES ? SLACK * 3 : 0);
    if (delta === 0) return;
    // Hold the highlight until the scroll stops moving (or the user takes over).
    const held = { name, y: -1 };
    lock.current = held;
    let last = window.scrollY;
    let still = 0;
    let frames = 0;
    const release = () => {
      window.removeEventListener("wheel", release);
      window.removeEventListener("touchstart", release);
      window.removeEventListener("keydown", release);
      if (lock.current !== held) return;
      // Could not reach the top (end of page)? Keep it lit until the user scrolls away.
      const unreached = target.getBoundingClientRect().top > pinnedBottom(bar) + SLACK;
      if (unreached) held.y = window.scrollY;
      else lock.current = null;
      sync.current();
    };
    const tick = () => {
      if (lock.current !== held) return;
      const y = window.scrollY;
      still = Math.abs(y - last) < 0.5 ? still + 1 : 0;
      last = y;
      if (still >= 8 || ++frames > 150) release();
      else requestAnimationFrame(tick);
    };
    window.addEventListener("wheel", release, { passive: true, once: true });
    window.addEventListener("touchstart", release, { passive: true, once: true });
    window.addEventListener("keydown", release, { once: true });
    requestAnimationFrame(tick);
  };

  return (
    <div ref={wrap} data-category-bar className="sticky top-[calc(var(--studio-header-offset,0px)+var(--tabbar-h,0px))] z-10 transition-[top] duration-[250ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none mt-3 bg-background py-0.5">
      <div
        ref={rowRef}
        role="tablist"
        aria-label="Service categories"
        className="relative flex gap-2 overflow-x-auto px-0.5 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {[ALL_SERVICES, ...categories].map((name) => {
          const isActive = name === active;
          return (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => choose(name)}
              className={`min-h-[44px] shrink-0 rounded-[var(--radius-full)] border px-4 py-1.5 font-[family-name:var(--font-inter)] text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                isActive
                  ? "border-foreground bg-foreground text-background"
                  : "border-muted text-muted-foreground hover:border-foreground/40 hover:text-foreground"
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
