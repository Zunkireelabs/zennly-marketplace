import Image from "next/image";
import type { Provider } from "@/lib/providers";
import { HeroPhotoButton, HeroPhotoTile } from "./hero-actions";

/** Tiles in the desktop grid: one big photo plus a 2x2 block. Fewer photos fall back to one image. */
const GRID_TILES = 5;

/**
 * Studio photos. Desktop (lg+) shows a grid inside the page width: one big photo spanning two rows
 * and four small ones, each opening the viewer at that photo. It sits under the solid nav (the
 * "studio" nav variant), so it needs no top scrim. Mobile and tablet keep the swipeable strip
 * under the transparent nav, with its scrim.
 */
export function ProviderHero({ provider }: { provider: Provider }) {
  const alt = (i: number) =>
    i === 0 ? `${provider.name}, ${provider.modality} studio in ${provider.city}` : `${provider.name}, photo ${i + 1}`;
  const photos = provider.gallery.length > 0 ? provider.gallery : [provider.image];

  return (
    <div className="relative">
      {/* Desktop */}
      <div className="mx-auto hidden max-w-7xl px-6 lg:block">
        {photos.length >= GRID_TILES ? (
          <div className="grid h-[456px] grid-cols-[2fr_1fr_1fr] grid-rows-2 gap-2 overflow-hidden rounded-[var(--radius-lg)]">
            {photos.slice(0, GRID_TILES).map((src, i) => (
              <div key={src} className={`relative ${i === 0 ? "row-span-2" : ""}`}>
                <HeroPhotoTile
                  index={i}
                  src={src}
                  alt={alt(i)}
                  total={photos.length}
                  priority={i === 0}
                  sizes={i === 0 ? "(min-width: 1280px) 616px, 48vw" : "(min-width: 1280px) 304px, 24vw"}
                />
                {i === 0 && (
                  <div className="absolute bottom-5 left-5">
                    <HeroPhotoButton />
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="relative h-[456px] overflow-hidden rounded-[var(--radius-lg)]">
            <HeroPhotoTile index={0} src={photos[0]} alt={alt(0)} total={photos.length} priority sizes="(min-width: 1280px) 1232px, 96vw" />
            <div className="absolute bottom-5 left-5">
              <HeroPhotoButton />
            </div>
          </div>
        )}
      </div>

      {/* Mobile and tablet: swipeable strip */}
      <div className="relative lg:hidden">
        <div
          className="flex h-[52vh] min-h-[320px] snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="group"
          aria-label={`${provider.name} photos, swipe to browse`}
        >
          {provider.gallery.map((src, i) => (
            <div key={src} className="relative h-full w-full shrink-0 snap-center">
              <Image
                src={src}
                alt={alt(i)}
                fill
                priority={i === 0}
                sizes="100vw"
                className="object-cover"
              />
            </div>
          ))}
        </div>
        <span className="pointer-events-none absolute inset-0 bg-accent/12 mix-blend-multiply" />
        <span className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-foreground/55 to-transparent" />
        <div className="absolute bottom-4 left-4">
          <HeroPhotoButton />
        </div>
      </div>
    </div>
  );
}
