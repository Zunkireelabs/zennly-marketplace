/**
 * ZMKT-41 server timing: one `[timing]` console line per request, so production logs show which
 * awaited lookup makes a page slow. Measurement only. To remove: delete this file and its test,
 * and the `startTiming` / `timing.` lines in the studio page and book layout.
 *
 *   [timing] studio slug=nuad-thai-spa getProvider=12ms status=340ms(miss) liveServices=900ms total=1312ms
 *
 * Put nothing in a line but the page name, the slug and step names: no ids, no user data.
 */

export type Timing = {
  /** Await `fn`, record how long it took under `step` (with an optional note, e.g. `miss`), return its result. */
  time<T>(step: string, fn: () => Promise<T>, note?: string): Promise<T>;
  /** Print the line. Call once, in a `finally`, so redirects and 404s still print. */
  flush(): void;
};

export function formatTimingLine(
  page: string,
  slug: string,
  steps: { step: string; ms: number; note?: string }[],
  totalMs: number,
): string {
  const parts = steps.map((s) => `${s.step}=${Math.round(s.ms)}ms${s.note ? `(${s.note})` : ""}`);
  return `[timing] ${page} slug=${slug} ${parts.join(" ")}${parts.length ? " " : ""}total=${Math.round(totalMs)}ms`;
}

export function startTiming(page: string, slug: string): Timing {
  const t0 = performance.now();
  const steps: { step: string; ms: number; note?: string }[] = [];
  return {
    async time(step, fn, note) {
      const start = performance.now();
      try {
        return await fn();
      } finally {
        steps.push({ step, ms: performance.now() - start, note });
      }
    },
    flush() {
      console.log(formatTimingLine(page, slug, steps, performance.now() - t0));
    },
  };
}
