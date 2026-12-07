"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { CubeIcon, ImagesIcon } from "./icons";
import { RoundShareSave } from "./hero-actions";
import { useProviderUi } from "./provider-shell";

const PILL =
  "flex h-9 items-center gap-1.5 rounded-[var(--radius-full)] bg-foreground/55 px-3.5 text-xs font-semibold text-white backdrop-blur-md transition-colors duration-150 hover:bg-foreground/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";

/** Most dots shown at once; longer galleries show a window that follows the current photo. */
const MAX_DOTS = 7;

/**
 * The phone and tablet photo strip: every photo, one per swipe (snap-stop always, so a fast flick
 * still stops on the next photo). Dots bottom-left follow the swipe, "View photos" bottom-right
 * opens the viewer at the photo on screen, Share and Save sit top-right.
 */
export function HeroStrip({ photos, alt }: { photos: string[]; alt: string[] }) {
  const { provider, openGallery, openTour } = useProviderUi();
  const scroller = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const width = el.clientWidth || 1;
      setCurrent(Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / width))));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [photos.length]);

  const start = Math.min(Math.max(0, current - Math.floor(MAX_DOTS / 2)), Math.max(0, photos.length - MAX_DOTS));
  const dots = photos.slice(start, start + MAX_DOTS).map((_, i) => start + i);

  return (
    <div className="relative">
      <div
        ref={scroller}
        className="flex h-[52vh] min-h-[320px] snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label={`${provider.name} photos, swipe to browse`}
      >
        {photos.map((src, i) => (
          <div key={src} className="relative h-full w-full shrink-0 snap-center snap-always">
            <Image src={src} alt={alt[i]} fill priority={i === 0} sizes="100vw" className="object-cover" />
          </div>
        ))}
      </div>
      <span className="pointer-events-none absolute inset-0 bg-accent/12 mix-blend-multiply" />

      <div className="absolute right-2 top-2">
        <RoundShareSave slug={provider.slug} name={provider.name} />
      </div>

      {/* Both sit clear of the sheet's rounded edge, which overlaps the photo's last 24px; the dots
          are centred on the pill's line. */}
      {photos.length > 1 && (
        <div
          className="pointer-events-none absolute bottom-[51px] left-4 flex items-center gap-1.5"
          data-photo-dots
          data-current={current + 1}
          aria-hidden
        >
          {dots.map((i) => (
            <span
              key={i}
              className={`rounded-[var(--radius-full)] bg-white shadow-[0_0_2px_rgba(0,0,0,0.4)] transition-[width,opacity] duration-200 ${
                i === current ? "h-1.5 w-4 opacity-100" : "size-1.5 opacity-60"
              }`}
            />
          ))}
        </div>
      )}

      <div className="absolute bottom-9 right-4 flex gap-2">
        {provider.tour && (
          <button type="button" onClick={openTour} className={PILL}>
            <CubeIcon width={15} height={15} />
            Tour
          </button>
        )}
        <button
          type="button"
          onClick={() => openGallery(current)}
          aria-label={`View photos, photo ${current + 1} of ${photos.length}`}
          className={PILL}
        >
          <ImagesIcon width={15} height={15} />
          View photos
        </button>
      </div>
    </div>
  );
}
