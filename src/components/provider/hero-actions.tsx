"use client";

import Image from "next/image";
import { toast, type ToasterProps } from "sonner";
import { useSaved } from "@/lib/saved/use-saved";
import { CubeIcon, HeartIcon, ImagesIcon, ShareIcon } from "./icons";
import { useProviderUi } from "./provider-shell";

const HERO_BTN =
  "flex h-11 items-center gap-2 rounded-[var(--radius-md)] bg-foreground/80 px-5 font-[family-name:var(--font-inter)] text-xs font-semibold uppercase tracking-[0.08em] text-white backdrop-blur transition-colors duration-150 hover:bg-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";

/** One photo of the desktop hero grid: a button that opens the viewer at this photo. */
export function HeroPhotoTile({
  index,
  src,
  alt,
  total,
  priority = false,
  sizes,
}: {
  index: number;
  src: string;
  alt: string;
  total: number;
  priority?: boolean;
  sizes: string;
}) {
  const { openGallery } = useProviderUi();
  return (
    <button
      type="button"
      onClick={() => openGallery(index)}
      aria-label={`Open photo ${index + 1} of ${total}`}
      className="group absolute inset-0 overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-accent"
    >
      <Image
        src={src}
        alt={alt}
        fill
        priority={priority}
        sizes={sizes}
        className="object-cover transition-[transform,filter] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.03] group-hover:brightness-95"
      />
      <span className="pointer-events-none absolute inset-0 bg-accent/12 mix-blend-multiply" />
    </button>
  );
}

/** Buttons that sit on the hero photo, bottom-left ("View all photos", "Virtual tour"). */
export function HeroPhotoButton() {
  const { provider, openGallery, openTour } = useProviderUi();
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={() => openGallery(0)} className={HERO_BTN}>
        <ImagesIcon width={18} height={18} />
        View all photos ({provider.gallery.length})
      </button>
      {provider.tour && (
        <button type="button" onClick={openTour} className={HERO_BTN}>
          <CubeIcon width={18} height={18} />
          Virtual tour
        </button>
      )}
    </div>
  );
}

/** The site-wide top-right toast would sit on these round buttons (top-right of the photo), so
 * studio Save/Share toasts go to the bottom centre: on desktop that is over the content column,
 * clear of the booking card on the right; below lg it is above the sticky Book now bar (the
 * Toaster's mobile bottom offset). Other toasts stay top-right. */
const STUDIO_TOAST = { position: "bottom-center" } as const satisfies { position: ToasterProps["position"] };
const studioToastPosition = () => STUDIO_TOAST.position;

const ROUND_BTN =
  "group flex size-11 items-center justify-center rounded-[var(--radius-full)] focus-visible:outline-none";
const ROUND_FACE =
  "flex size-10 items-center justify-center rounded-[var(--radius-full)] bg-foreground/55 text-white backdrop-blur-md transition-colors duration-150 group-hover:bg-foreground/75 group-focus-visible:ring-2 group-focus-visible:ring-white";

/** Share and Save as round dark-glass buttons on the photo (top-right): 40px to the eye, 44px to the
 * thumb. Signed in, saves sync to the account; signed out, they stay on the device until the
 * visitor logs in (saved-sync.tsx merges them in at that point). */
export function RoundShareSave({ slug, name }: { slug: string; name: string }) {
  const { saved, toggle } = useSaved(slug, name, studioToastPosition);

  const share = async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied", STUDIO_TOAST);
    } catch {
      toast.error("Couldn't copy the link", { ...STUDIO_TOAST, description: url });
    }
  };

  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={share} aria-label="Share" className={ROUND_BTN}>
        <span className={ROUND_FACE}>
          <ShareIcon width={18} height={18} />
        </span>
      </button>
      <button type="button" aria-pressed={saved} aria-label="Save" onClick={toggle} className={ROUND_BTN}>
        <span className={ROUND_FACE}>
          <HeartIcon width={18} height={18} className={saved ? "fill-error text-error" : ""} />
        </span>
      </button>
    </div>
  );
}
