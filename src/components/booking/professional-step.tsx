"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ANY_STAFF, bookUrl, earliestMissingStep } from "@/lib/booking/booking-route";
import type { EngineTherapist } from "@/lib/booking/engine-data";
import { CloseIcon, StarIcon, UsersIcon } from "@/components/provider/icons";
import { Notice, StepHeader, SummaryPanel } from "./ui";
import { useBookFlow } from "./flow";

const avatarClass =
  "flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-full)] bg-muted text-base font-semibold text-muted-foreground";

function Avatar({ person, size = "h-12 w-12" }: { person: EngineTherapist; size?: string }) {
  // A plain img: staff photos come from the studio's own storage, which is not in the image allowlist.
  // eslint-disable-next-line @next/next/no-img-element
  if (person.photoUrl) return <img src={person.photoUrl} alt="" className={`${avatarClass} ${size} object-cover`} />;
  return (
    <span aria-hidden="true" className={`${avatarClass} ${size}`}>
      {(person.name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

function Rating({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <StarIcon width={12} height={12} className="text-warning" />
      <span className="tabular-nums">{value.toFixed(1)}</span>
    </span>
  );
}

/** ③ Choose who does the service, or "Any professional" for the most free times. */
export function ProfessionalStep() {
  const { provider, engine, params, branchReady, staff, go } = useBookFlow();
  const [profile, setProfile] = useState<EngineTherapist | null>(null);
  const branch = engine.selectedBranch;
  const { branchesLoaded } = engine;

  // Missing branch or service: back to that step. (Staff is what this step is for, so it is not checked.)
  useEffect(() => {
    if (!branchesLoaded) return;
    const missing = earliestMissingStep({ branch: params.branch, service: params.service });
    if (missing === "location" || missing === "services") go(missing, params, "replace");
  }, [branchesLoaded, params, go]);

  // The studio doesn't offer a choice, or fewer than two people can do this service: nothing to choose.
  useEffect(() => {
    if (!branchReady || !staff.ready || !branch || !params.service) return;
    // After a staff refusal the list can shrink below two: keep the customer's notice on Time, or they'd lose why.
    const notice = params.notice === "staff" ? "staff" : undefined;
    if (staff.list.length < 2) go("time", { branch: branch.id, service: params.service, date: params.date, notice }, "replace");
  }, [branchReady, staff.ready, staff.list.length, branch, params.service, params.date, params.notice, go]);
  useEffect(() => {
    if (branchesLoaded && branchReady && !staff.on && branch && params.service) {
      go("time", { branch: branch.id, service: params.service, date: params.date }, "replace");
    }
  }, [branchesLoaded, branchReady, staff.on, branch, params.service, params.date, go]);

  const loading = !branchReady || !staff.ready || staff.list.length < 2;
  const failed = staff.failed;
  const selected = staff.choice.kind === "kept" ? staff.choice.staffId : staff.choice.kind === "any" ? ANY_STAFF : null;

  // Choosing a card is the choice: it goes straight on to Time. Back from Time returns here with it marked.
  const pick = (id: string) => {
    if (!branch || !params.service) return;
    go("time", { branch: branch.id, service: params.service, staff: id, date: params.date });
  };
  const next = () => selected && pick(selected);

  const cardClass = (checked: boolean) =>
    `rounded-[var(--radius-md)] border transition-colors duration-150 ${checked ? "border-primary bg-primary/5" : "border-border bg-card hover:border-foreground/30"}`;
  const buttonClass =
    "flex w-full items-center gap-3 rounded-[var(--radius-md)] p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

  return (
    <div className="flex flex-col gap-8">
      <StepHeader step="professional" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Choose a professional" className="min-w-0 pb-24 lg:pb-0">
          <h2 className="text-2xl font-semibold">Select professional</h2>
          <p className="mt-1 text-sm text-muted-foreground">Choose who you would like, or let the studio pick for the most free times.</p>

          {params.notice === "staff" && (
            <div className="mt-4">
              <Notice tone="error">That professional can&apos;t take this booking. Please choose someone else, or any professional.</Notice>
            </div>
          )}
          {staff.choice.kind === "not-eligible" && params.notice !== "staff" && (
            <div className="mt-4">
              <Notice>That professional doesn&apos;t do this service. Please choose again.</Notice>
            </div>
          )}

          {failed ? (
            <div className="mt-4 flex flex-col items-start gap-3">
              <Notice tone="error" role="alert">
                We couldn&apos;t load the list of professionals. Check your connection and try again.
              </Notice>
              <button
                type="button"
                onClick={staff.retry}
                className="text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline"
              >
                Try again
              </button>
            </div>
          ) : loading ? (
            <ul aria-label="Loading professionals" className="mt-4 flex flex-col gap-2">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex h-[4.5rem] animate-pulse items-center gap-3 rounded-[var(--radius-md)] border border-border bg-muted/50 p-4">
                  <span className="h-12 w-12 rounded-[var(--radius-full)] bg-muted" />
                  <span className="flex flex-col gap-2">
                    <span className="h-3 w-32 rounded bg-muted" />
                    <span className="h-3 w-20 rounded bg-muted" />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <ul role="radiogroup" aria-label="Professional" className="mt-4 flex flex-col gap-2">
              <li className={cardClass(selected === ANY_STAFF)}>
                <button type="button" role="radio" aria-checked={selected === ANY_STAFF} onClick={() => pick(ANY_STAFF)} className={buttonClass}>
                  <span aria-hidden="true" className={`${avatarClass} h-12 w-12`}>
                    <UsersIcon width={22} height={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">Any professional</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">Most free times</span>
                  </span>
                </button>
              </li>
              {staff.list.map((t) => {
                const checked = selected === t.id;
                const hasProfile = Boolean(t.bio || t.experienceYears);
                return (
                  <li key={t.id} data-staff-id={t.id} className={cardClass(checked)}>
                    <button type="button" role="radio" aria-checked={checked} onClick={() => pick(t.id)} className={buttonClass}>
                      <Avatar person={t} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{t.name}</span>
                        {t.position && <span className="mt-0.5 block truncate text-xs text-muted-foreground">{t.position}</span>}
                        {staff.ratings && t.rating !== null && (
                          <span className="mt-1 block">
                            <Rating value={t.rating} />
                          </span>
                        )}
                      </span>
                    </button>
                    {hasProfile && (
                      // Beside the radio button, not inside it, so opening a profile never selects the person.
                      <div className="-mt-2 px-4 pb-3 pl-[4.75rem]">
                        <button
                          type="button"
                          onClick={() => setProfile(t)}
                          className="text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline"
                        >
                          View profile
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {!loading && branch && (
            <p className="mt-4 text-xs text-muted-foreground">
              <Link href={bookUrl(provider.slug, "services", { branch: branch.id })} className="underline-offset-4 hover:underline">
                Change service
              </Link>
            </p>
          )}
        </section>
        <SummaryPanel actionLabel="Continue" onAction={next} disabled={!selected} />
      </div>
      {profile && <ProfileSheet person={profile} showRating={staff.ratings} onClose={() => setProfile(null)} onChoose={() => {
          setProfile(null);
          pick(profile.id);
        }} />}
    </div>
  );
}

/** A professional's profile: a bottom sheet on a phone, a centred card from `sm` up. */
function ProfileSheet({ person, showRating, onClose, onChoose }: { person: EngineTherapist; showRating: boolean; onClose: () => void; onChoose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  // The latest onClose, without making the focus handling below start over on every render.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    // Opened from the "View profile" button: give focus back to it on close.
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab" || !dialogRef.current) return;
      // Keep Tab inside the dialog: the controls behind it are not reachable while it is open.
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>("button:not([tabindex='-1']), a[href]")];
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !dialogRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !dialogRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="presentation">
      <button type="button" aria-label="Close profile" tabIndex={-1} onClick={onClose} className="absolute inset-0 cursor-default bg-foreground/40" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${person.name}, profile`}
        className="relative flex max-h-[85dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-[var(--radius-lg)] border border-border bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-card-foreground shadow-[var(--shadow-floating)] sm:rounded-[var(--radius-lg)]"
      >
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
            className="-mr-2 -mt-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-full)] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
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
      </div>
    </div>
  );
}
