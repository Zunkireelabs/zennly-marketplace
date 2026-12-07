"use client";

import { useEffect, useRef, useState } from "react";
import { headerOffsetAfterJump } from "./studio-header-offset";

export const SECTION_TABS = [
  { id: "overview", label: "Overview" },
  { id: "services", label: "Services" },
  { id: "reviews", label: "Reviews" },
  { id: "amenities", label: "Amenities" },
  { id: "location", label: "Location" },
  { id: "policies", label: "Policies" },
] as const;

const INTERRUPTS = ["wheel", "touchstart", "keydown"] as const;

/**
 * Sticky anchor tabs with scroll-spy (pattern from stayvista.com's villa page). The active tab
 * is the last section (in page order) inside the upper-third band of the viewport, i.e. the one
 * the reader has scrolled into. The observer only reports sections whose state changed, so we
 * keep the set of sections currently in the band across callbacks instead of trusting one batch.
 */
export function TabBar() {
  const [active, setActive] = useState<string>(SECTION_TABS[0].id);
  const nav = useRef<HTMLElement>(null);
  const row = useRef<HTMLUListElement>(null);
  // Set while a tapped jump is scrolling: scroll-spy keeps tracking the band but leaves the tapped
  // tab lit (a short section like Amenities would otherwise hand the underline to the next one).
  // Same idea as category-tabs' `lock`. Holds the function that releases it.
  const lock = useRef<(() => void) | null>(null);
  const spy = useRef<() => void>(() => {});

  // Publish our height so the Services category row can stick directly below us.
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--tabbar-h", `${el.offsetHeight}px`);
    publish();
    const ro = new ResizeObserver(publish);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--tabbar-h");
    };
  }, []);

  useEffect(() => {
    const nodes = SECTION_TABS.map((t) => document.getElementById(t.id)).filter(
      (n): n is HTMLElement => Boolean(n)
    );
    const inBand = new Set<string>();
    const compute = () => {
      const current = SECTION_TABS.map((t) => t.id).filter((id) => inBand.has(id)).pop();
      if (current) setActive(current);
    };
    spy.current = compute;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) inBand.add(e.target.id);
          else inBand.delete(e.target.id);
        }
        if (lock.current) return;
        compute();
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: 0 }
    );
    nodes.forEach((n) => observer.observe(n));
    return () => {
      observer.disconnect();
      spy.current = () => {};
    };
  }, []);

  useEffect(() => () => lock.current?.(), []);

  // Hold the tapped tab until the jump's scroll settles: scrollend where the browser has it, else
  // 150ms without a scroll event. Any wheel, touch or key from the user releases it at once and
  // hands the underline back to scroll-spy, so scrolling mid-jump is never stuck.
  const holdUntilSettled = () => {
    lock.current?.();
    const QUIET = 150;
    const hasScrollEnd = "onscrollend" in window;
    let timer = 0;
    const release = (resync: boolean) => {
      if (lock.current !== done) return;
      lock.current = null;
      window.clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", onSettle);
      for (const type of INTERRUPTS) window.removeEventListener(type, onUser);
      if (resync) spy.current();
    };
    const done = () => release(false);
    const onSettle = () => release(false);
    const onUser = () => release(true);
    // With scrollend, the timer only covers a jump that never moves (already in place). Without it,
    // every scroll event restarts the quiet period.
    const onScroll = () => {
      window.clearTimeout(timer);
      if (!hasScrollEnd) timer = window.setTimeout(onSettle, QUIET);
    };
    lock.current = done;
    timer = window.setTimeout(onSettle, QUIET);
    window.addEventListener("scroll", onScroll, { passive: true });
    if (hasScrollEnd) window.addEventListener("scrollend", onSettle);
    for (const type of INTERRUPTS) window.addEventListener(type, onUser, { passive: true });
  };

  // On a phone the row scrolls sideways: when scroll-spy moves the active tab off the visible part
  // of the row, slide the row (and only the row) to show it. Not scrollIntoView: that may also
  // scroll the page vertically, the kind of jump ZMKT-42 removed.
  useEffect(() => {
    const ul = row.current;
    if (!ul || ul.scrollWidth <= ul.clientWidth) return;
    const link = ul.querySelector<HTMLElement>(`a[href="#${active}"]`);
    if (!link) return;
    const pad = parseFloat(getComputedStyle(ul).paddingLeft) || 0;
    const left = link.getBoundingClientRect().left - ul.getBoundingClientRect().left + ul.scrollLeft;
    const right = left + link.offsetWidth;
    let target: number | null = null;
    if (left - pad < ul.scrollLeft) target = left - pad;
    else if (right + pad > ul.scrollLeft + ul.clientWidth) target = right + pad - ul.clientWidth;
    if (target === null) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    ul.scrollTo({ left: Math.max(0, target), behavior: reduce ? "auto" : "smooth" });
  }, [active]);

  const jump = (event: React.MouseEvent, id: string) => {
    event.preventDefault();
    const node = document.getElementById(id);
    if (!node) return;
    setActive(id);
    holdUntilSettled();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Lands the section where its scroll-margin says (under the tab bar). On a phone an upward jump
    // brings the studio header back, so leave room for it as well.
    const margin = parseFloat(getComputedStyle(node).scrollMarginTop) || 0;
    const raw = node.getBoundingClientRect().top - margin;
    window.scrollBy({ top: raw - headerOffsetAfterJump(raw), behavior: reduce ? "auto" : "smooth" });
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <nav
      ref={nav}
      aria-label="Page sections"
      className="sticky top-[var(--studio-header-offset,60px)] z-20 -mx-6 mt-2 border-b border-border bg-background/95 backdrop-blur transition-[top] duration-[250ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none lg:top-0 lg:mx-0 lg:transition-none"
    >
      {/* Full bleed on a phone, scrolling sideways. The 1px bottom padding (taken back by the negative
          margin) keeps the active bar, which sits on the nav's line, inside the scroll box. */}
      <ul
        ref={row}
        className="-mb-px flex gap-7 overflow-x-auto px-6 pb-px [scrollbar-width:none] lg:gap-12 lg:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {SECTION_TABS.map((tab) => {
          const isActive = tab.id === active;
          return (
            <li key={tab.id} className="shrink-0">
              <a
                href={`#${tab.id}`}
                onClick={(e) => jump(e, tab.id)}
                aria-current={isActive ? "true" : undefined}
                className="group relative flex h-12 items-center whitespace-nowrap rounded-[4px] text-[15px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-[current=true]:text-foreground lg:h-[52px]"
              >
                {tab.label}
                {/* The ink bar on the line: full width when active, a faint short preview on hover. */}
                <span
                  aria-hidden
                  className="absolute inset-x-0 -bottom-px h-[3px] scale-x-0 rounded-t-[2px] bg-foreground transition-[transform,opacity] duration-[250ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-x-[0.35] group-hover:opacity-25 group-aria-[current=true]:scale-x-100 group-aria-[current=true]:opacity-100 motion-reduce:transition-none"
                />
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
