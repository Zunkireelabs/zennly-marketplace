"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatDuration } from "@/lib/providers";
import { bookUrl, notOfferedMessage, resolveServiceChoice } from "@/lib/booking/booking-route";
import { addPick, comboBlocks, hasProfessionalStep, picksToParams, removePick } from "@/lib/booking/booking-picks";
import { branchMissing } from "@/lib/booking/engine-branches";
import { Price } from "@/components/ui/price";
import { CategoryTabs, GROUP_ATTR, scrollBelowBars } from "@/components/provider/category-tabs";
import { ServiceDescription } from "@/components/provider/service-description";
import { CheckIcon } from "@/components/provider/icons";
import { Notice, StepHeader, SummaryPanel } from "./ui";
import { useBookFlow } from "./flow";
import { Amount } from "./visit-parts";

/** ② Pick one service, or several when the studio allows it (ZMKT-83). The choice is kept in the URL, so a refresh or Back never loses it. */
export function ServicesStep() {
  const { provider, engine, params, branchReady, multiBranch, staff, visit, go } = useBookFlow();
  const [note, setNote] = useState<string | null>(null);
  const branch = engine.selectedBranch;
  const { branchesLoaded, branches, servicesLoaded } = engine;

  // No branch (or one that doesn't exist) in the URL: back to Location, keeping the service.
  useEffect(() => {
    if (branchMissing(branchesLoaded, branches.map((b) => b.id), params.branch)) go("location", { service: params.service }, "replace");
  }, [branchesLoaded, branches, params.branch, params.service, go]);

  const offeredIds = engine.services.map((s) => s.id);
  const offered = provider.services.filter((s) => offeredIds.includes(s.id));
  // The picked ids in pick order. Several off: at most one.
  const ids = visit.picks.ids;
  // What the branch is asked about: the one service, or (several on) the first one it doesn't offer.
  const choice = resolveServiceChoice(visit.on ? (ids.find((id) => !offeredIds.includes(id)) ?? ids[0]) : params.service, offeredIds);

  // A service carried over from the studio page that this branch doesn't offer: say so, once, and
  // leave nothing selected (the URL drops it).
  useEffect(() => {
    if (!branchReady || !servicesLoaded || visit.pending || !branch || choice.kind !== "not-offered") return;
    const name = provider.services.find((s) => s.id === choice.serviceId)?.name ?? "That service";
    // Found out only once the branch's services have loaded, and the URL is about to drop the service,
    // so the message has to be kept here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNote(notOfferedMessage(name, branch.name));
    // Only that one goes; the other picks stay.
    const kept = ids.filter((id) => id !== choice.serviceId);
    go("services", { branch: branch.id, service: visit.on ? kept.join(",") || undefined : undefined }, "replace");
  }, [branchReady, servicesLoaded, branch, choice.kind, choice, provider.services, go, visit.pending, visit.on, ids]);

  const loading = !branchReady || !servicesLoaded || visit.pending;
  const nothing = !loading && offered.length === 0;
  const selectedId = choice.kind === "kept" ? choice.serviceId : null;
  // Tabs and groups share one ordered list: the categories this branch actually offers.
  const categories = provider.serviceCategories.filter((c) => offered.some((s) => s.category === c));
  const groups = categories.map((name) => ({ name, rows: offered.filter((s) => s.category === name) }));

  // Arriving with ?service=<id>: bring that service into view once, under the pinned row. Arrival is
  // handled once the list has loaded, with or without a service, so choosing one afterwards never scrolls.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || loading) return;
    arrived.current = true;
    if (!selectedId) return;
    const el = document.querySelector<HTMLElement>(`[data-service-id="${CSS.escape(selectedId)}"]`);
    if (el) requestAnimationFrame(() => scrollBelowBars(el));
  }, [loading, selectedId]);

  const select = (id: string) => {
    if (!branch) return;
    go("services", { branch: branch.id, service: id }, "replace");
  };
  // The Professional step comes next when the studio lets customers choose, unless the list is already
  // known to have fewer than two people (then there is nothing to choose).
  // Several services: tap to add, tap again to remove, pick order kept (A3).
  const held = useRef<{ id: string; top: number } | null>(null);
  const toggle = (id: string, el: Element) => {
    if (!branch) return;
    const nextPicks = ids.includes(id) ? removePick(visit.picks, id) : addPick(visit.picks, id);
    held.current = { id, top: el.getBoundingClientRect().top };
    const value = visit.choose(nextPicks);
    // Staff goes in the URL only once the Professional step has put it there.
    const staffValue = params.staff ? value : undefined;
    go("services", { branch: branch.id, service: picksToParams(nextPicks).service, staff: staffValue, date: params.date, time: params.time }, "replace");
  };
  // The max note appearing above the list must not move the card from under the finger (A4).
  useLayoutEffect(() => {
    const h = held.current;
    if (!h) return;
    held.current = null;
    const el = document.querySelector(`[data-service-id="${CSS.escape(h.id)}"] button`);
    if (el) window.scrollBy({ top: el.getBoundingClientRect().top - h.top, behavior: "instant" });
  }, [params.service]);
  const atMax = visit.on && ids.length >= visit.max;
  const soloPicked = visit.on ? ids.find(visit.isSolo) : undefined;
  const soloWord = (id: string) => (visit.isCouple(id) ? "couple service" : "combo");

  const next = () => {
    if (visit.on) {
      if (!branch || ids.length === 0) return;
      const choose = hasProfessionalStep(staff.on, ids.length, visit.lists[ids[0]]?.map((t) => t.id));
      go(choose ? "professional" : "time", { branch: branch.id, service: params.service, staff: choose ? params.staff : undefined, date: params.date, time: params.time });
      return;
    }
    if (!branch || !selectedId) return;
    const choose = staff.on && (!staff.ready || staff.list.length >= 2);
    go(choose ? "professional" : "time", { branch: branch.id, service: selectedId, date: params.date });
  };

  return (
    <div className="flex flex-col gap-8">
      <StepHeader step="services" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-label="Choose a service" className={`min-w-0 lg:pb-0 ${atMax ? "pb-32" : "pb-24"}`}>
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="text-2xl font-semibold">Services</h2>
            {multiBranch && branch && (
              <Link
                href={bookUrl(provider.slug, "location", { service: (visit.on ? params.service : selectedId) ?? undefined })}
                className={`text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline ${visit.on ? "inline-flex min-h-11 items-center text-right" : ""}`}
              >
                Change location · {branch.name}
              </Link>
            )}
          </div>
          {!nothing && (
            <p className="mt-1 text-sm text-muted-foreground">
              {visit.on
                ? `Pick up to ${visit.max} services. They're done back to back, in the order you pick.`
                : "Pick one service. To book more, book them one after another."}
            </p>
          )}

          {note && (
            <div className="mt-4">
              <Notice tone="error">{note}</Notice>
            </div>
          )}

          {(atMax || soloPicked) && (
            <div className="mt-4">
              <Notice>
                {soloPicked
                  ? `A ${soloWord(soloPicked)} is booked on its own. Remove it to pick other services.`
                  : `Up to ${visit.max} services per booking. Remove one to pick another.`}
              </Notice>
            </div>
          )}

          {loading ? (
            <p className="mt-4 text-sm text-muted-foreground">Loading services…</p>
          ) : nothing ? (
            <div className="mt-4">
              <Notice>No services can be booked online at this location right now.</Notice>
            </div>
          ) : (
            <>
              {categories.length > 1 && <CategoryTabs categories={categories} />}
              <div className="mt-2 flex flex-col gap-6">
                {groups.map(({ name, rows }) => (
                  <div key={name} {...{ [GROUP_ATTR]: name }}>
                    {categories.length > 1 && (
                      <h3 className="font-[family-name:var(--font-inter)] text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                        {name}
                      </h3>
                    )}
                    <ul role={visit.on ? undefined : "radiogroup"} aria-label={name} className="mt-3 flex flex-col gap-2">
                      {rows.map((s) => {
                        if (visit.on) {
                          const picked = ids.includes(s.id);
                          const soloBlocked = !picked && comboBlocks(ids, s.id, visit.isSolo);
                          return (
                            <li
                              key={s.id}
                              data-service-id={s.id}
                              className={`rounded-[var(--radius-md)] border transition-colors duration-150 ${
                                picked ? "border-primary bg-primary/5" : "border-border bg-card hover:border-foreground/30"
                              }`}
                            >
                              <button
                                type="button"
                                aria-pressed={picked}
                                disabled={!picked && (atMax || soloBlocked)}
                                onClick={(e) => toggle(s.id, e.currentTarget)}
                                className="group flex w-full items-end gap-3 rounded-[var(--radius-md)] p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed"
                              >
                                <span className="min-w-0 flex-1 group-disabled:opacity-45">
                                  <span className="block text-sm font-semibold">{s.name}</span>
                                  <span className="mt-0.5 block text-xs text-muted-foreground">{formatDuration(s.durations)}</span>
                                  <span className="mt-2 block font-mono text-sm tabular-nums">
                                    <Amount value={s.price} />
                                  </span>
                                  {soloBlocked && visit.isSolo(s.id) && !soloPicked && (
                                    <span className="mt-1 block text-xs">A {soloWord(s.id)} is booked on its own.</span>
                                  )}
                                </span>
                                <span
                                  aria-hidden="true"
                                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-full)] border text-xl group-disabled:opacity-45 ${
                                    picked ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"
                                  }`}
                                >
                                  {picked ? <CheckIcon width={18} height={18} /> : "+"}
                                </span>
                              </button>
                              {s.description && (
                                <div className="-mt-2 px-4 pb-4">
                                  <ServiceDescription text={s.description} />
                                </div>
                              )}
                            </li>
                          );
                        }
                        const checked = s.id === selectedId;
                        return (
                          // The description (and its "View more") sits beside the radio button, not inside it,
                          // so expanding it never selects the service.
                          <li
                            key={s.id}
                            data-service-id={s.id}
                            className={`rounded-[var(--radius-md)] border transition-colors duration-150 ${
                              checked ? "border-primary bg-primary/5" : "border-border bg-card hover:border-foreground/30"
                            }`}
                          >
                            <button
                              type="button"
                              role="radio"
                              aria-checked={checked}
                              onClick={() => select(s.id)}
                              className="flex w-full items-start gap-3 rounded-[var(--radius-md)] p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                              <span
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-full)] border ${
                                  checked ? "border-primary bg-primary" : "border-border"
                                }`}
                              >
                                {checked && <span className="h-2 w-2 rounded-[var(--radius-full)] bg-primary-foreground" />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex items-baseline justify-between gap-3">
                                  <span className="text-sm font-semibold">{s.name}</span>
                                  <span className="font-mono text-sm tabular-nums">
                                    <Price amount={s.price} engineProviderId={provider.engineProviderId} />
                                  </span>
                                </span>
                                <span className="mt-0.5 block text-xs text-muted-foreground">{formatDuration(s.durations)}</span>
                              </span>
                            </button>
                            {s.description && (
                              <div className="-mt-2 px-4 pb-4 pl-[3.25rem]">
                                <ServiceDescription text={s.description} />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
        {!nothing && <SummaryPanel actionLabel="Continue" onAction={next} disabled={visit.on ? ids.length === 0 || visit.pending : !selectedId} />}
      </div>
    </div>
  );
}
