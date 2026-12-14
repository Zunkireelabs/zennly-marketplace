"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { formatDuration } from "@/lib/providers";
import { ANY_STAFF, bookUrl, earliestMissingStep } from "@/lib/booking/booking-route";
import { chooseEach, chooseFor, chooseForAll, doesAll, EACH, type PickState } from "@/lib/booking/booking-picks";
import type { EngineTherapist } from "@/lib/booking/engine-data";
import { ChevronRightIcon, UsersIcon } from "@/components/provider/icons";
import { Notice, StepHeader, SummaryPanel } from "./ui";
import { useBookFlow } from "./flow";
import { Sheet, SheetHeader } from "./sheet";
import { Avatar, avatarClass, ProfileSheet } from "./staff-bits";
import { linkButtonClass, PersonCard, ServicePeople } from "./visit-parts";
import type { RowPrice } from "./visit";

/**
 * ZMKT-83 (A7-A9): who does the visit. One person for everything, "Any professional", or (view=each) a person
 * for each service.
 */
export function VisitProfessionalStep() {
  const { provider, engine, params, branchReady, staff, visit, go } = useBookFlow();
  const [profile, setProfile] = useState<EngineTherapist | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const branch = engine.selectedBranch;
  const { branchesLoaded, servicesLoaded } = engine;
  const { picks, rows, lists } = visit;
  const count = picks.ids.length;
  const each = params.view === "each" && count >= 2;

  useEffect(() => {
    if (!branchesLoaded) return;
    const missing = earliestMissingStep({ branch: params.branch, service: params.service });
    if (missing === "location" || missing === "services") go(missing, params, "replace");
  }, [branchesLoaded, params, go]);

  // A service this branch doesn't offer: the Services step drops it and says so (A21).
  const notOffered = branchReady && servicesLoaded && picks.ids.some((id) => !engine.services.some((s) => s.id === id));
  useEffect(() => {
    if (notOffered) go("services", params, "replace");
  }, [notOffered, params, go]);

  // Nothing to choose (A7): the studio's choice is off, or one service that fewer than 2 people do.
  const nothing = branchReady && (!staff.on || (count === 1 && (lists[picks.ids[0]]?.length ?? 2) < 2));
  useEffect(() => {
    if (!nothing || !branch || !params.service) return;
    const notice = params.notice === "staff" ? "staff" : undefined;
    go("time", { branch: branch.id, service: params.service, date: params.date, notice }, "replace");
  }, [nothing, branch, params.service, params.date, params.notice, go]);

  // A card is marked only once something was chosen.
  const selected = params.staff || params.view ? picks.mode : null;
  const toTime = (next: PickState) => {
    if (branch) go("time", { branch: branch.id, service: params.service, staff: visit.choose(next), date: params.date });
  };
  const toEach = () => {
    if (branch) go("professional", { branch: branch.id, service: params.service, staff: visit.choose(chooseEach(picks)), date: params.date, view: "each" });
  };
  const next = () => {
    if (each) toTime(picks);
    else if (selected === EACH) toEach();
    else if (selected) toTime(chooseForAll(picks, selected === ANY_STAFF ? null : selected));
  };

  const loading = !branchReady || !visit.ready || nothing;
  // Only people who do ALL the picked services are offered for the whole visit; the rest are hidden (A8).
  const everyone = loading ? [] : doesAll(picks.ids.map((id) => (lists[id] ?? []).map((t) => t.id)));
  const people = everyone.map((id) => lists[picks.ids[0]]!.find((t) => t.id === id)!);
  const normal = sum(picks.ids.map((id) => visit.priceOf(id, null)));
  const row = open ? rows.find((r) => r.serviceId === open) : null;

  return (
    <div className="flex flex-col gap-8">
      <StepHeader step="professional" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Choose a professional" className="min-w-0 pb-24 lg:pb-0">
          <h2 className="text-2xl font-semibold">Select professional</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {each ? "Choose who does each service." : "Choose who you would like, or let the studio assign someone."}
          </p>

          {params.notice === "staff" && (
            <div className="mt-4">
              <Notice tone="error">That professional can&apos;t take this booking. Please choose someone else, or any professional.</Notice>
            </div>
          )}
          {count === 1 && staff.choice.kind === "not-eligible" && params.notice !== "staff" && (
            <div className="mt-4">
              <Notice>That professional doesn&apos;t do this service. Please choose again.</Notice>
            </div>
          )}

          {visit.failed ? (
            <div className="mt-4 flex flex-col items-start gap-1">
              <Notice tone="error" role="alert">
                We couldn&apos;t load the list of professionals. Check your connection and try again.
              </Notice>
              <button type="button" onClick={visit.retry} className={linkButtonClass}>
                Try again
              </button>
            </div>
          ) : loading ? (
            <ul aria-label="Loading professionals" className="mt-4 flex flex-col gap-2">
              {[0, 1, 2].map((i) => (
                <li key={i} className="flex h-20 animate-pulse items-center gap-3 rounded-[var(--radius-md)] border border-border bg-muted/50 p-4">
                  <span className="h-12 w-12 rounded-[var(--radius-full)] bg-muted" />
                  <span className="h-3 w-32 rounded bg-muted" />
                </li>
              ))}
            </ul>
          ) : each ? (
            <ul className="mt-4 flex flex-col gap-2">
              {rows.map((r) => (
                <li key={r.serviceId} className="rounded-[var(--radius-md)] border border-border bg-card p-4">
                  <p className="text-sm font-semibold">{r.name}</p>
                  <p className="text-xs text-muted-foreground">{formatDuration([r.minutes])}</p>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={`${r.name}: ${r.person?.name ?? "Any professional"}. Change`}
                    onClick={() => setOpen(r.serviceId)}
                    className="mt-3 inline-flex min-h-11 max-w-full items-center gap-2 rounded-[var(--radius-full)] border border-border py-1 pl-1.5 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    {r.person ? (
                      <Avatar person={r.person} size="h-8 w-8 text-sm" />
                    ) : (
                      <span aria-hidden="true" className={`${avatarClass} h-8 w-8`}>
                        <UsersIcon width={16} height={16} />
                      </span>
                    )}
                    <span className="truncate">{r.person?.name ?? "Any professional"}</span>
                    <ChevronRightIcon width={14} height={14} className="shrink-0 rotate-90" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul role="radiogroup" aria-label="Professional" className="mt-4 flex flex-col gap-2">
              <PersonCard
                checked={selected === ANY_STAFF}
                onClick={() => toTime(chooseForAll(picks, null))}
                title="Any professional"
                subtitle="The studio will assign someone"
              />
              {count >= 2 && (
                <PersonCard checked={selected === EACH} onClick={toEach} icon="+" title="Choose a person for each service" subtitle="Pick who does what" />
              )}
              {people.map((t) => {
                const theirs = sum(picks.ids.map((id) => visit.priceOf(id, t.id)));
                return (
                  <PersonCard
                    key={t.id}
                    checked={selected === t.id}
                    onClick={() => toTime(chooseForAll(picks, t.id))}
                    person={t}
                    title={t.name}
                    subtitle={t.position}
                    showRating={staff.ratings}
                    cost={theirs === normal ? undefined : theirs}
                  >
                    {Boolean(t.bio || t.experienceYears) && (
                      // Beside the radio button, not inside it, so opening a profile never selects the person.
                      <div className="-mt-3 px-4 pb-2 pl-[4.75rem]">
                        <button type="button" onClick={() => setProfile(t)} className={`${linkButtonClass} text-xs`}>
                          View profile
                        </button>
                      </div>
                    )}
                  </PersonCard>
                );
              })}
            </ul>
          )}
          {!loading && branch && (
            <p className="mt-2 text-xs text-muted-foreground">
              <Link
                href={bookUrl(provider.slug, "services", { branch: branch.id, service: params.service, staff: params.staff })}
                className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
              >
                Change service
              </Link>
            </p>
          )}
        </section>
        <SummaryPanel actionLabel="Continue" onAction={next} disabled={loading || visit.failed || (!each && !selected)} />
      </div>
      {row && (
        <Sheet label={row.name} onClose={() => setOpen(null)} className="gap-4 px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <SheetHeader title={row.name} onClose={() => setOpen(null)} />
          <ServicePeople
            serviceId={row.serviceId}
            onChoose={(personId) => {
              if (branch) {
                const value = visit.choose(chooseFor(picks, row.serviceId, personId));
                go("professional", { ...params, staff: value }, "replace");
              }
              setOpen(null);
            }}
          />
        </Sheet>
      )}
      {profile && (
        <ProfileSheet
          person={profile}
          showRating={staff.ratings}
          onClose={() => setProfile(null)}
          onChoose={() => {
            setProfile(null);
            toTime(chooseForAll(picks, profile.id));
          }}
        />
      )}
    </div>
  );
}

/** A visit's price from its rows': still loading, or any row unknown, says so rather than guess. */
function sum(prices: RowPrice[]): RowPrice {
  if (prices.includes(undefined)) return undefined;
  if (prices.includes(null)) return null;
  return (prices as number[]).reduce((a, b) => a + b, 0);
}
