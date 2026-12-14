"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import type { Provider } from "@/lib/providers";
import { ANY_STAFF, type BookParams } from "@/lib/booking/booking-route";
import { dropIneligible, EACH, picksFromParams, picksToParams, type PickState } from "@/lib/booking/booking-picks";
import { needsPersonPrice, priceMayChange, rowPrice, visitTotal, type PricedService } from "@/lib/booking/engine-price";
import {
  fetchEngineCoupleServiceIds,
  fetchEnginePersonPrice,
  fetchEngineQuote,
  fetchEngineStaffByService,
  fetchEngineTieredServiceIds,
  type EngineTherapist,
  type VisitQuote,
} from "@/lib/booking/engine-data";
import { useVisitTimes } from "./visit-times";
import type { useEngineBooking } from "@/lib/booking/use-engine-booking";

/**
 * ZMKT-83: the several-services side of a booking: the picks, who can do each one and what each row costs.
 * Only used while the studio takes more than one service; otherwise nothing here is read.
 */

/** undefined = still loading ("…"), null = unknown ("Price at studio"). */
export type RowPrice = number | null | undefined;

export type VisitRow = {
  serviceId: string;
  name: string;
  minutes: number;
  personId: string | null;
  /** null for "Any", or while the person's list is loading. */
  person: EngineTherapist | null;
  price: RowPrice;
};

export function useVisit({
  provider,
  engine,
  params,
  branchReady,
  max,
  refused,
}: {
  provider: Provider;
  engine: ReturnType<typeof useEngineBooking>;
  params: BookParams;
  branchReady: boolean;
  /** The studio's max; null until read. */
  max: number | null;
  /** The date of a booking just refused on Confirm. */
  refused?: string;
}) {
  const on = (max ?? 1) > 1;
  const staffOn = engine.showStaffSelection;
  const orgSlug = provider.engineProviderId;
  const branchId = engine.selectedBranch?.id;

  // What the customer chose, kept for services they remove and add again (A11). The URL wins where it says.
  const [memory, setMemory] = useState<PickState>(() => picksFromParams(params));
  const fromUrl = useMemo(() => picksFromParams(params), [params]);
  const ids = fromUrl.ids;

  // Who can do each picked service: missing = loading, null = the read failed.
  const [lists, setLists] = useState<Record<string, EngineTherapist[] | null>>({});
  const asked = useRef(new Set<string>());
  const [attempt, setAttempt] = useState(0);
  const idsKey = ids.join(",");
  const { orgLoaded } = engine;
  useEffect(() => {
    if (!on || !orgLoaded || !branchReady || !orgSlug || !branchId) return;
    const need = (idsKey ? idsKey.split(",") : []).filter((id) => !asked.current.has(id));
    if (need.length === 0) return;
    need.forEach((id) => asked.current.add(id));
    // Keyed by service, and this mount has one branch (BookFlow is keyed on it): a late answer is still right.
    // Staff choice off (A18): the ids only, for the times. Nobody is shown.
    fetchEngineStaffByService(orgSlug, branchId, need, !staffOn).then((got) => setLists((l) => ({ ...l, ...got })));
  }, [on, orgLoaded, staffOn, branchReady, orgSlug, branchId, idsKey, attempt]);

  // ZMKT-87: read every list again, so someone just switched off drops out of the picks.
  const reload = useCallback(() => {
    asked.current.clear();
    setLists({});
    setAttempt((n) => n + 1);
  }, []);

  const retry = useCallback(() => {
    const failed = Object.keys(lists).filter((id) => lists[id] === null);
    failed.forEach((id) => asked.current.delete(id));
    setLists((l) => Object.fromEntries(Object.entries(l).filter(([, v]) => v !== null)));
    setAttempt((n) => n + 1);
  }, [lists]);

  const picks = useMemo<PickState>(() => {
    // Staff choice off: every row is Any, whatever a URL says (A18).
    if (!staffOn) return { ids, who: {}, mode: ANY_STAFF };
    const chosen = params.staff ? fromUrl : memory;
    return dropIneligible(
      {
        ids,
        who: params.staff ? { ...memory.who, ...fromUrl.who } : memory.who,
        mode: params.view === "each" || memory.mode === EACH ? EACH : chosen.mode,
      },
      (id) => lists[id]?.map((t) => t.id)
    );
  }, [staffOn, ids, params.staff, params.view, fromUrl, memory, lists]);

  // The services bookX prices by who does them. undefined = loading, null = couldn't be read.
  const [tiered, setTiered] = useState<Set<string> | null | undefined>(undefined);
  useEffect(() => {
    if (on && orgSlug) fetchEngineTieredServiceIds(orgSlug).then(setTiered);
  }, [on, orgSlug]);

  // ZMKT-87: couple services are booked on their own, like combos.
  const [couples, setCouples] = useState<string[]>([]);
  useEffect(() => {
    if (on && orgSlug) fetchEngineCoupleServiceIds(orgSlug).then(setCouples, () => {});
  }, [on, orgSlug]);

  const service = useCallback(
    (id: string) => {
      const listed = provider.services.find((s) => s.id === id);
      const live = engine.services.find((s) => s.id === id);
      return {
        name: listed?.name ?? live?.name ?? "Service",
        minutes: listed ? Math.max(...listed.durations) : (live?.durationMinutes ?? 0),
        priceNpr: live?.priceNpr ?? listed?.price ?? 0,
        isCombo: live?.isCombo ?? false,
      };
    },
    [provider.services, engine.services]
  );

  // A13: named people's own prices. Read for what is picked; the fetcher asks bookX once per pair.
  const [personPrices, setPersonPrices] = useState<Record<string, number | null>>({});
  const priced = useCallback(
    (id: string): PricedService => {
      const s = service(id);
      return { id, priceNpr: s.priceNpr, isCombo: s.isCombo, tiered: tiered ? tiered.has(id) : null };
    },
    [service, tiered]
  );
  const pairs = on && staffOn && tiered !== undefined ? ids.flatMap((id) => (lists[id] ?? []).map((t) => [id, t.id] as const)) : [];
  const pairsKey = pairs.map((p) => p.join(":")).join(",");
  useEffect(() => {
    for (const [serviceId, personId] of pairs) {
      const s = priced(serviceId);
      if (!needsPersonPrice(s)) continue;
      fetchEnginePersonPrice(s, personId).then((v) => setPersonPrices((m) => ({ ...m, [`${serviceId}:${personId}`]: v })));
    }
    // `pairs` is rebuilt every render; its key says when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairsKey, priced]);

  const priceOf = useCallback(
    (serviceId: string, personId: string | null): RowPrice => {
      const s = priced(serviceId);
      if (personId === null) return s.priceNpr;
      if (tiered === undefined) return undefined;
      return needsPersonPrice(s) ? personPrices[`${serviceId}:${personId}`] : rowPrice(s, personId);
    },
    [priced, tiered, personPrices]
  );

  const own: VisitRow[] = picks.ids.map((serviceId) => {
    const s = service(serviceId);
    const personId = picks.who[serviceId] ?? null;
    return {
      serviceId,
      name: s.name,
      minutes: s.minutes,
      personId,
      person: (personId && lists[serviceId]?.find((t) => t.id === personId)) || null,
      price: priceOf(serviceId, personId),
    };
  });

  const pathname = usePathname();
  const times = useVisitTimes({ engine, orgSlug, on, branchReady, rows: own, lists, date: params.date, time: params.time, picking: pathname.endsWith("/time"), refused });

  // ZMKT-87 (B3): on Confirm, with 2+ services, prices and total are bookX's quote, never our own sum.
  const multi = on && picks.ids.length > 1;
  const confirming = pathname.endsWith("/confirm");
  const [quoteTick, setQuoteTick] = useState(0);
  const quoteKey =
    multi && confirming && branchReady && branchId && params.date && params.time
      ? JSON.stringify([branchId, params.date, params.time, own.map((r) => ({ serviceId: r.serviceId, therapistId: r.personId })), quoteTick])
      : null;
  const [quoted, setQuoted] = useState<{ key: string; data: VisitQuote | null } | null>(null);
  useEffect(() => {
    if (!quoteKey || !orgSlug) return;
    let cancelled = false;
    const [branch, date, time, asked] = JSON.parse(quoteKey) as [string, string, string, { serviceId: string; therapistId: string | null }[]];
    const done = (data: VisitQuote | null) => !cancelled && setQuoted({ key: quoteKey, data });
    fetchEngineQuote(orgSlug, branch, date, time, asked).then(done, () => done(null));
    return () => {
      cancelled = true;
    };
  }, [quoteKey, orgSlug]);
  /** undefined = loading (or nothing to quote), null = couldn't be read. */
  const quote = quoteKey && quoted?.key === quoteKey ? quoted.data : undefined;
  const quoteOk = quote && quote.ok ? quote : null;

  const rows: VisitRow[] = !quoteKey
    ? own
    : own.map((r, i) =>
        quoteOk
          ? { ...r, name: quoteOk.rows[i].name || r.name, minutes: quoteOk.rows[i].minutes, price: quoteOk.rows[i].price }
          : { ...r, price: quote === undefined ? undefined : null }
      );

  return {
    on,
    /** Free days and times for these rows. */
    times,
    /** A URL with several services, before the studio's max is read: the steps wait rather than drop any. */
    pending: max === null && ids.length > 1,
    max: max ?? 1,
    picks,
    rows,
    totalMinutes: rows.reduce((sum, r) => sum + r.minutes, 0),
    /** null while a price is still loading. On Confirm: the quote's total, or null without one. */
    total: quoteKey
      ? quoteOk && { totalNpr: quoteOk.total, isFrom: false }
      : rows.some((r) => r.price === undefined)
        ? null
        : visitTotal(rows.map((r) => r.price as number | null)),
    multi,
    /** Says under the total that the price may change. */
    priceNote: on && priceMayChange(rows, tiered),
    quote,
    requote: () => setQuoteTick((n) => n + 1),
    reload,
    lists,
    ready: ids.every((id) => Boolean(lists[id])),
    failed: ids.some((id) => lists[id] === null),
    retry,
    priceOf,
    couples,
    isCouple: (id: string) => couples.includes(id),
    /** Booked on its own: a combo or a couple service. */
    isSolo: (id: string) => service(id).isCombo || couples.includes(id),
    /** Record a choice; returns the URL's staff value for it. */
    choose: (next: PickState) => {
      setMemory(next);
      return picksToParams(next).staff;
    },
  };
}

export type Visit = ReturnType<typeof useVisit>;
