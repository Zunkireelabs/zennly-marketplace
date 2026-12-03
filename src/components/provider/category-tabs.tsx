"use client";

/** The pill row that switches service category, shared by the studio page and the booking Services step. */
export function CategoryTabs({
  categories,
  active,
  onChange,
}: {
  categories: string[];
  active: string;
  onChange: (name: string) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Service categories"
      className="mt-5 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {categories.map((name) => {
        const isActive = name === active;
        return (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(name)}
            className={`min-h-[36px] shrink-0 rounded-[var(--radius-full)] border px-4 py-1.5 font-[family-name:var(--font-inter)] text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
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
  );
}
