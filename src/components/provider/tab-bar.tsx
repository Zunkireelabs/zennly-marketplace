"use client";

import { useEffect, useRef, useState } from "react";
import { pillClass } from "@/components/ui/pill";

export const SECTION_TABS = [
  { id: "overview", label: "Overview" },
  { id: "services", label: "Services" },
  { id: "reviews", label: "Reviews" },
  { id: "amenities", label: "Amenities" },
  { id: "location", label: "Location" },
  { id: "policies", label: "Policies" },
] as const;

/**
 * Sticky anchor tabs with scroll-spy (pattern from stayvista.com's villa page). The active tab
 * is the last section (in page order) inside the upper-third band of the viewport, i.e. the one
 * the reader has scrolled into. The observer only reports sections whose state changed, so we
 * keep the set of sections currently in the band across callbacks instead of trusting one batch.
 */
export function TabBar() {
  const [active, setActive] = useState<string>(SECTION_TABS[0].id);
  const nav = useRef<HTMLElement>(null);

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
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) inBand.add(e.target.id);
          else inBand.delete(e.target.id);
        }
        const current = SECTION_TABS.map((t) => t.id).filter((id) => inBand.has(id)).pop();
        if (current) setActive(current);
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: 0 }
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, []);

  const jump = (event: React.MouseEvent, id: string) => {
    event.preventDefault();
    const node = document.getElementById(id);
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    node.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", `#${id}`);
  };

  return (
    <nav
      ref={nav}
      aria-label="Page sections"
      className="sticky top-0 z-20 mt-2 border-b border-border bg-background/95 backdrop-blur"
    >
      <ul className="flex gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {SECTION_TABS.map((tab) => {
          const isActive = tab.id === active;
          return (
            <li key={tab.id} className="shrink-0">
              {/* Hover chip + underline preview + press feedback so the tabs read as clickable. */}
              <a
                href={`#${tab.id}`}
                onClick={(e) => jump(e, tab.id)}
                aria-current={isActive ? "true" : undefined}
                className={`my-3 ${pillClass({ selected: isActive })}`}
              >
                {tab.label}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
