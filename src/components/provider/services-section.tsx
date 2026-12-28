"use client";

import { useEffect } from "react";
import { formatDuration } from "@/lib/providers";
import { NO_SERVICES } from "@/lib/booking/availability";
import { AmenityIcon } from "./amenity-icons";
import { useProviderUi } from "./provider-shell";
import { Price } from "@/components/ui/price";
import { ServiceDescription } from "./service-description";
import { CategoryTabs, GROUP_ATTR } from "./category-tabs";

export function ServicesSection() {
  const { provider, availability, openBooking } = useProviderUi();
  // Every category under its own subheading, in the studio's category order (the tabs use the same order).
  const groups = provider.serviceCategories.map((name) => ({
    name,
    rows: provider.services.filter((s) => s.category === name),
  }));

  // The page streams in behind its loading screen, so a link to #services is jumped to here (ZMKT-200).
  useEffect(() => {
    if (window.location.hash === "#services") document.getElementById("services")?.scrollIntoView();
  }, []);

  return (
    <section id="services" className="scroll-mt-20 pt-12">
      <h2 className="text-2xl font-semibold">Services</h2>

      {provider.services.length === 0 ? (
        <p className="mt-4 rounded-[var(--radius-md)] bg-muted px-4 py-3 text-sm text-muted-foreground">{NO_SERVICES}</p>
      ) : (
        <CategoryTabs categories={provider.serviceCategories} />
      )}

      <div className="mt-2 flex flex-col gap-6">
        {groups.map(({ name, rows }) => (
          <div key={name} {...{ [GROUP_ATTR]: name }}>
            <h3 className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {name}
            </h3>
            <ul className="mt-3 flex flex-col divide-y divide-border rounded-[var(--radius-lg)] border border-border bg-card">
              {rows.map((service) => (
                <li key={service.id} className="flex items-start justify-between gap-4 p-5">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold">{service.name}</h3>
                    {formatDuration(service.durations) && (
                      <p className="mt-0.5 text-sm text-muted-foreground">{formatDuration(service.durations)}</p>
                    )}
                    <ServiceDescription text={service.description} />
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-3">
                    {/* One price: what the studio's booking system charges with no staff chosen. */}
                    <p className="font-mono text-base font-semibold tabular-nums">
                      <Price amount={service.price} engineProviderId={provider.engineProviderId} />
                    </p>
                    {availability.state === "live" && (
                    <button
                      type="button"
                      onClick={() => openBooking({ serviceId: service.id })}
                      aria-label={`Book ${service.name}`}
                      className="h-10 rounded-[var(--radius-md)] border-[1.5px] border-primary px-5 text-sm font-semibold text-primary transition-colors duration-150 hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
                    >
                      Book
                    </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* `included` and `addOns` are seeded placeholder content. book-spa's services RPC supplies
          neither, so for engine-connected providers these would render invented extras (and in USD)
          next to the studio's real catalogue. Hide the whole block for them rather than show
          fabricated items on a real business's page; demo providers keep it. */}
      {!provider.engineProviderId && (
      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <div>
          <h3 className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Included with every visit
          </h3>
          <ul className="mt-3 flex flex-col gap-2">
            {provider.included.map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-sm">
                <AmenityIcon name={item} width={20} height={20} className="mt-px shrink-0 text-primary" />
                {item}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Optional extras
          </h3>
          <ul className="mt-3 flex flex-col gap-2">
            {provider.addOns.map((item) => (
              <li key={item.name} className="flex items-start justify-between gap-3 text-sm">
                <span className="flex items-start gap-2.5">
                  <AmenityIcon name={item.name} width={20} height={20} className="mt-px shrink-0 text-primary" />
                  {item.name}
                </span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {item.price === 0 ? "Free" : <>+<Price amount={item.price} /></>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      )}
    </section>
  );
}
