"use client";

import { useEffect, useRef } from "react";

/** The first tab: every service, grouped under its category. */
export const ALL_SERVICES = "All services";

/**
 * The pill row that switches service category, shared by the studio page and the booking Services step.
 * It sticks while the list scrolls (inside its own section only), just under the studio page's sticky
 * TabBar (which publishes its height as --tabbar-h; unset on the booking page, so 0). The list must be
 * the next sibling element: after a switch it is scrolled back into view if the user was past its top.
 */
export function CategoryTabs({
  categories,
  active,
  onChange,
}: {
  categories: string[];
  active: string;
  onChange: (name: string) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  // Keep the active pill in view inside the swipeable row (horizontal only: never moves the page).
  useEffect(() => {
    const row = rowRef.current;
    const tab = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!row || !tab) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: reduce ? "auto" : "smooth" });
  }, [active]);

  const choose = (name: string) => {
    onChange(name);
    requestAnimationFrame(() => {
      const bar = wrap.current;
      const list = bar?.nextElementSibling;
      if (!bar || !list) return;
      const below = parseFloat(getComputedStyle(bar).top) + bar.offsetHeight;
      const delta = list.getBoundingClientRect().top - below;
      if (delta >= 0) return;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollBy({ top: delta, behavior: reduce ? "auto" : "smooth" });
    });
  };

  return (
    <div ref={wrap} className="sticky top-[var(--tabbar-h,0px)] z-10 mt-3 bg-background py-0.5">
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
