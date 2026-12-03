import { SiteNav } from "@/components/layout/site-nav";

/** Shown while the server loads a studio page. Same bands as the page (hero, tab bar, service rows), so nothing jumps. */
export default function StudioLoading() {
  return (
    <div className="relative flex min-h-full flex-col bg-background">
      <SiteNav variant="solid" />
      <main role="status" aria-label="Loading studio" className="flex-1 pb-28 lg:pb-16">
        <div className="h-[260px] w-full bg-muted motion-safe:animate-pulse lg:h-[62vh] lg:max-h-[640px] lg:min-h-[440px]" />
        <div className="mx-auto max-w-7xl px-6">
          <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0">
              <div className="mt-5 h-4 w-56 max-w-full rounded-full bg-muted motion-safe:animate-pulse" />
              <div className="mt-5 flex gap-2 border-b border-border pb-3">
                {[72, 88, 80, 96].map((w) => (
                  <div key={w} className="h-9 rounded-full bg-muted motion-safe:animate-pulse" style={{ width: w }} />
                ))}
              </div>
              <div className="mt-8 h-8 w-2/3 rounded-[var(--radius-sm)] bg-muted motion-safe:animate-pulse" />
              <div className="mt-4 h-4 w-full rounded-full bg-muted motion-safe:animate-pulse" />
              <div className="mt-2 h-4 w-5/6 rounded-full bg-muted motion-safe:animate-pulse" />
              <ul className="mt-10 space-y-3">
                {Array.from({ length: 4 }, (_, i) => (
                  <li key={i} className="flex items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-4">
                    <div className="min-w-0 flex-1">
                      <div className="h-4 w-1/2 rounded-full bg-muted motion-safe:animate-pulse" />
                      <div className="mt-2 h-3 w-1/3 rounded-full bg-muted motion-safe:animate-pulse" />
                    </div>
                    <div className="h-10 w-20 rounded-full bg-muted motion-safe:animate-pulse" />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
        <span className="sr-only">Loading studio…</span>
      </main>
    </div>
  );
}
