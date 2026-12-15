"use client";

import { useEffect, useId, useRef, useState } from "react";

/**
 * One line of a service description, with a "View more" toggle only when the text is really cut off.
 * Truncation is measured (scrollWidth vs clientWidth), not guessed from the character count, and
 * re-measured when the width changes (rotating a phone, resizing the window).
 */
export function ServiceDescription({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || expanded) return;
    const measure = () => setTruncated(el.scrollWidth > el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, expanded]);

  if (!text) return null;

  return (
    <div className="mt-1.5 max-w-prose">
      <p
        ref={ref}
        id={id}
        className={`text-sm text-muted-foreground ${expanded ? "" : "truncate"}`}
      >
        {text}
      </p>
      {(truncated || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((v) => !v)}
          // The ::after gives a 44px tap area without changing how it looks (ZMKT-83).
          className="relative mt-1 after:absolute after:inset-x-0 after:-inset-y-3 text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
        >
          {expanded ? "View less" : "View more"}
        </button>
      )}
    </div>
  );
}
