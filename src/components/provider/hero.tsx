import type { Provider } from "@/lib/providers";
import { HeroPhotoButton, HeroPhotoTile, RoundShareSave } from "./hero-actions";
import { HeroStrip } from "./hero-strip";

/** Tiles in the desktop grid: one big photo plus a 2x2 block. Fewer photos fall back to one image. */
const GRID_TILES = 5;

/**
 * Studio photos. Desktop (lg+) shows a grid inside the page width: one big photo spanning two rows
 * and four small ones, each opening the viewer at that photo, with Share and Save on the top-right
 * tile. Phone and tablet: the swipeable strip, sticky under the studio header (it follows the
 * header through --studio-header-offset) so the page's sheet slides up over it.
 */
export function ProviderHero({ provider }: { provider: Provider }) {
  const alt = (i: number) =>
    i === 0 ? `${provider.name}, ${provider.modality} studio in ${provider.city}` : `${provider.name}, photo ${i + 1}`;
  const photos = provider.gallery.length > 0 ? provider.gallery : [provider.image];

  return (
    <div className="sticky top-[var(--studio-header-offset,60px)] transition-[top] duration-[250ms] ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none lg:relative lg:top-auto lg:transition-none" data-studio-photo>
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
                {i === 2 && (
                  <div className="absolute right-3 top-3">
                    <RoundShareSave slug={provider.slug} name={provider.name} />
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
            <div className="absolute right-3 top-3">
              <RoundShareSave slug={provider.slug} name={provider.name} />
            </div>
          </div>
        )}
      </div>

      {/* Mobile and tablet: swipeable strip */}
      <div className="lg:hidden">
        <HeroStrip photos={photos} alt={photos.map((_, i) => alt(i))} />
      </div>
    </div>
  );
}
