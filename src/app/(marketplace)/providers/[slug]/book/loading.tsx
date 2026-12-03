/** Shown while a booking step loads. The booking layout (nav, studio band) is already on screen above it. */
export default function BookStepLoading() {
  return (
    <div role="status" aria-label="Loading booking step" className="space-y-4">
      <div className="h-7 w-56 max-w-full rounded-[var(--radius-sm)] bg-muted motion-safe:animate-pulse" />
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-4">
          <div className="min-w-0 flex-1">
            <div className="h-4 w-1/2 rounded-full bg-muted motion-safe:animate-pulse" />
            <div className="mt-2 h-3 w-1/3 rounded-full bg-muted motion-safe:animate-pulse" />
          </div>
          <div className="h-10 w-20 rounded-full bg-muted motion-safe:animate-pulse" />
        </div>
      ))}
      <span className="sr-only">Loading…</span>
    </div>
  );
}
