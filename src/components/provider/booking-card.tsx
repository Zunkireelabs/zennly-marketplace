"use client";

import { formatDuration } from "@/lib/providers";
import { isEngineActive } from "@/lib/booking/engine-flag";
import { studioCancelText } from "@/lib/booking/cancel-deadline";
import { branchDirectionsUrl } from "@/lib/directions";
import { PinIcon, ShieldIcon, StarIcon } from "./icons";
import { BoxSnow } from "@/components/festive/scenes";
import { useProviderUi } from "./provider-shell";
import { Price } from "@/components/ui/price";
import { DemoPill } from "@/components/ui/demo-pill";
import { BookingOffBar, BookingOffCard } from "./booking-off";
import { hasRating } from "@/lib/rating";

/**
 * Sticky booking card beside the studio content, below the photo grid. No service picker: Book now
 * opens the booking flow, where services are chosen. Desktop only: on mobile the MobileBookBar
 * below takes over.
 */
export function BookingCard() {
  const { provider, availability, selectedServices, totalPrice, totalMinutes, openBooking } = useProviderUi();

  return (
    <div className="relative rounded-[var(--radius-lg)] border border-border bg-card p-6 text-card-foreground shadow-[var(--shadow-floating)]">
      <BoxSnow />
      <p className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {provider.modality} · {provider.location}
      </p>
      <p className="mt-2 flex flex-wrap items-center gap-2.5 text-2xl font-normal uppercase leading-tight tracking-[0.03em]">
        {provider.name}
        {availability.state === "demo" && <DemoPill />}
      </p>
      <p className="mt-2 flex items-center gap-1.5 text-sm">
        {!provider.isNew && hasRating(provider) && (
          <>
            <StarIcon width={14} height={14} className="text-warning" />
            <span className="font-semibold tabular-nums">{provider.rating.toFixed(1)}</span>
          </>
        )}
        {(provider.isNew || hasRating(provider)) && (
          <span className="text-muted-foreground">
            {provider.isNew ? "New to Zennly" : `· ${provider.reviewCount} reviews`}
          </span>
        )}
      </p>

      {availability.state !== "live" ? (
        <BookingOffCard availability={availability} />
      ) : (
        <>
      <div className="mt-5 flex items-baseline justify-between border-t border-border pt-5">
        {selectedServices.length > 0 ? (
          <>
            <span className="text-sm text-muted-foreground">
              Total · {formatDuration([totalMinutes])}
            </span>
            <span className="font-mono text-2xl font-semibold tabular-nums"><Price amount={totalPrice} engineProviderId={provider.engineProviderId} /></span>
          </>
        ) : (
          <>
            <span className="text-sm text-muted-foreground">Starting from</span>
            <span className="font-mono text-2xl font-semibold tabular-nums"><Price amount={provider.fromPrice} engineProviderId={provider.engineProviderId} /></span>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => openBooking()}
        className="mt-4 h-12 w-full rounded-[var(--radius-md)] bg-primary text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
      >
        Book now
      </button>

      <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldIcon width={16} height={16} className="mt-px shrink-0" />
        {isEngineActive(provider.engineProviderId)
          ? `You pay at the studio. ${studioCancelText(provider.cancelCutoffHours, provider.rescheduleCutoffHours)}`
          : "Free cancellation until 24 hours before. You pay at the studio."}
      </p>
        </>
      )}

      {provider.address && (
        <div className="mt-5 flex gap-2.5 border-t border-border pt-5 text-sm">
          <PinIcon width={18} height={18} className="mt-px shrink-0 text-primary" />
          <div>
            <p>{provider.address}</p>
            <a
              href={branchDirectionsUrl(provider.name, provider.address, provider.branchMapsUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block font-medium text-primary underline-offset-4 hover:underline"
            >
              Get directions
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

export function MobileBookBar() {
  const { provider, availability, selectedServices, totalPrice, openBooking } = useProviderUi();
  if (availability.state !== "live") return <BookingOffBar availability={availability} />;
  return (
    <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-30 flex min-h-[var(--bottom-bar-h)] items-center justify-between gap-4 border-t border-border bg-background/95 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur lg:hidden">
      <BoxSnow />
      <div>
        <p className="text-xs text-muted-foreground">
          {selectedServices.length > 0 ? `${selectedServices.length} selected` : "Starting from"}
        </p>
        <p className="font-mono text-lg font-semibold tabular-nums">
          <Price amount={selectedServices.length > 0 ? totalPrice : provider.fromPrice} engineProviderId={provider.engineProviderId} />
        </p>
      </div>
      <button
        type="button"
        onClick={() => openBooking()}
        className="h-12 min-w-40 rounded-[var(--radius-md)] bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
      >
        Book now
      </button>
    </div>
  );
}
