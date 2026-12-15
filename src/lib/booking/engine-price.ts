/**
 * The ONE price the marketplace shows for a bookable service.
 *
 * book-spa prices some services per staff tier, but the marketplace has no staff picker, so every
 * online booking is made with no staff chosen and book-spa charges the unassigned rate:
 * `effective_price_npr` (public_get_bookable_services). That is the only price a customer can
 * actually get here, so it is the only price we show, everywhere (page list, sidebar select, the
 * drawer rows, "Starting from", the confirm total). The tier min/max in the same response is
 * deliberately ignored: showing "Rs 1,200 – 8,600" would promise prices unreachable without
 * choosing staff. When a staff picker exists, ranges can come back (and this file changes).
 */
export function chargedPrice(row: { effective_price_npr?: unknown; price_npr?: unknown }): number {
  return Number(row.effective_price_npr ?? row.price_npr) || 0;
}

/** Base fields of one public_get_bookable_services row, shared by the page and the drawer. */
export function readBookableService(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name ?? "Service"),
    category: String(row.category_name ?? "Other"),
    durationMinutes: Number(row.duration_minutes) || 60,
    price: chargedPrice(row),
    description: typeof row.description === "string" ? row.description : null,
    isCombo: Boolean(row.is_combo),
  };
}

/** "Starting from": the cheapest charged price on offer, ignoring zero/unpriced rows. 0 if none. */
export function cheapestPrice(prices: readonly number[]): number {
  const priced = prices.filter((p) => p > 0);
  return priced.length > 0 ? Math.min(...priced) : 0;
}

/** ZMKT-83 (A13): what pricing a named person's row needs. tiered: null = price types couldn't be read. */
export type PricedService = { id: string; priceNpr: number; isCombo: boolean; tiered: boolean | null };

/**
 * Only a single tiered service has a per-person price to read, as bookX's price_for_booking. A combo never:
 * bookX prices it step by step (_combo_write_lines), and the RPC on the combo's own id returns its raw row.
 */
export function needsPersonPrice(service: PricedService): boolean {
  return service.tiered === true && !service.isCombo;
}

/**
 * One row's price. Anyone, or a service that isn't tiered: the normal price. Otherwise the person's own, and
 * null ("Price at studio") when it isn't read: another price is never shown as theirs. That includes a tiered
 * combo (steps differ by person).
 */
export function rowPrice(service: PricedService, personId: string | null, personPrice?: number | null): number | null {
  if (personId === null || service.tiered === false) return service.priceNpr;
  return needsPersonPrice(service) ? (personPrice ?? null) : null;
}

/** The rows' sum. isFrom = a row is unknown, so this reads "From Rs X". */
export function visitTotal(prices: readonly (number | null)[]): { totalNpr: number; isFrom: boolean } {
  return { totalNpr: prices.reduce<number>((sum, p) => sum + (p ?? 0), 0), isFrom: prices.includes(null) };
}

/** ZMKT-87: an "Any" row on a staff-priced service costs what the assigned person charges. Unknown price types: false. */
export function priceMayChange(rows: readonly { serviceId: string; personId: string | null }[], tiered: Set<string> | null | undefined): boolean {
  return rows.some((r) => r.personId === null && Boolean(tiered?.has(r.serviceId)));
}
