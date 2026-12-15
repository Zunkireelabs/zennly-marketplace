"use client";

import type { EngineTherapist } from "@/lib/booking/engine-data";
import { CloseIcon, StarIcon } from "@/components/provider/icons";
import { Sheet } from "./sheet";

export const avatarClass =
  "flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-full)] bg-muted text-base font-semibold text-muted-foreground";

export function Avatar({ person, size = "h-12 w-12" }: { person: EngineTherapist; size?: string }) {
  // A plain img: staff photos come from the studio's own storage, which is not in the image allowlist.
  // eslint-disable-next-line @next/next/no-img-element
  if (person.photoUrl) return <img src={person.photoUrl} alt="" className={`${avatarClass} ${size} object-cover`} />;
  return (
    <span aria-hidden="true" className={`${avatarClass} ${size}`}>
      {(person.name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

export function Rating({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <StarIcon width={12} height={12} className="text-warning" />
      <span className="tabular-nums">{value.toFixed(1)}</span>
    </span>
  );
}

/** A professional's profile: a bottom sheet on a phone, a centred card from `sm` up. */
export function ProfileSheet({ person, showRating, onClose, onChoose, backDepth }: { person: EngineTherapist; showRating: boolean; onClose: () => void; onChoose: () => void; backDepth?: number }) {
  return (
    <Sheet label={`${person.name}, profile`} closeLabel="Close profile" onClose={onClose} backDepth={backDepth} className="gap-4 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div className="flex items-start gap-4">
        <Avatar person={person} size="h-16 w-16 text-xl" />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold">{person.name}</h3>
          {person.position && <p className="text-sm text-muted-foreground">{person.position}</p>}
          {showRating && person.rating !== null && (
            <p className="mt-1">
              <Rating value={person.rating} />
            </p>
          )}
        </div>
        <button
          type="button"
          autoFocus
          aria-label="Close"
          onClick={onClose}
          className="relative -mr-2 -mt-2 after:absolute after:-inset-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-full)] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <CloseIcon />
        </button>
      </div>
      {person.experienceYears ? (
        <p className="text-sm">
          <span className="font-semibold">Experience: </span>
          {person.experienceYears} {person.experienceYears === 1 ? "year" : "years"}
        </p>
      ) : null}
      {person.bio && <p className="whitespace-pre-line text-sm text-muted-foreground">{person.bio}</p>}
      <button
        type="button"
        onClick={onChoose}
        className="h-12 w-full rounded-[var(--radius-md)] bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
      >
        Choose {person.name.split(" ")[0]}
      </button>
    </Sheet>
  );
}
