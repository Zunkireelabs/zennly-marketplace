/**
 * ZMKT-41 test fixtures: bookX PostgREST responses for fetchLiveServices, shaped like the real
 * rows (public_get_bookable_services, organizations, branches, branch_working_hours, rooms,
 * branch_service_links). Synthetic data: no real studio, no customer data.
 *
 * A scenario maps a URL prefix (after /rest/v1/) to a reply. A reply of `null` means the read
 * fails (HTTP 500), which is how the code sees a bookX hiccup.
 */

export const ORG_ID = "0rg00000-0000-4000-8000-000000000001";
export const B_MAIN = "b0000000-0000-4000-8000-00000000000a"; // bookable: hours + rooms
export const B_ANNEX = "b0000000-0000-4000-8000-00000000000b"; // not bookable: no rooms
export const B_CLOSED = "b0000000-0000-4000-8000-0000000000c0"; // inactive branch: never in the branches read

const S = (n: number) => `5e000000-0000-4000-8000-00000000000${n}`;

export const RPC_ROWS = [
  { id: S(1), name: "Thai Massage - 60min", category_name: "Massage", duration_minutes: 60, price_type: "flat", price_npr: 2500, effective_price_npr: 2500, description: "Classic", is_combo: false },
  { id: S(2), name: "Deep Tissue - 90min", category_name: "Massage", duration_minutes: 90, price_type: "tiered", price_npr: 3000, min_price: 2800, max_price: 4200, effective_price_npr: 3600, description: null, is_combo: false },
  { id: S(3), name: "Hair Spa", category_name: "Hair", duration_minutes: 45, price_npr: 1800, effective_price_npr: null },
  { id: S(4), name: "Annex-only Facial", category_name: "Facial", duration_minutes: 60, price_npr: 2200, effective_price_npr: 2200 },
  { id: S(5), name: "Old Branch Wrap", category_name: "Body", duration_minutes: 60, price_npr: 4000, effective_price_npr: 4000 },
  { id: S(6), name: "Consult", category_name: "Other", duration_minutes: 15, price_npr: 0, effective_price_npr: 0 },
];

const ORGS = [{ id: ORG_ID, industries: { enable_rooms: true } }];

const BRANCHES = [
  { id: B_ANNEX, name: "Annex", open_time: "10:00", close_time: "18:00", excluded_service_categories: null },
  { id: B_MAIN, name: "Main", open_time: "09:00", close_time: "20:00", excluded_service_categories: ["Hair"] },
];

const week = (branch: string, start: string, end: string, offDays: number[] = []) =>
  [0, 1, 2, 3, 4, 5, 6].map((d) => ({
    branch_id: branch,
    day_of_week: d,
    start_time: start,
    end_time: end,
    is_day_off: offDays.includes(d),
  }));

const HOURS = [...week(B_MAIN, "09:00", "20:00", [6]), ...week(B_ANNEX, "10:00", "18:00")];
const ROOMS = [{ branch_id: B_MAIN }, { branch_id: B_MAIN }];

// S(4) only at the annex (not bookable), S(5) only at an inactive branch, S(1) at both.
const LINKS = [
  { service_id: S(1), branch_id: B_MAIN },
  { service_id: S(1), branch_id: B_ANNEX },
  { service_id: S(4), branch_id: B_ANNEX },
  { service_id: S(5), branch_id: B_CLOSED },
];

export type Scenario = Record<string, unknown>;

const FULL: Scenario = {
  "rpc/public_get_bookable_services": RPC_ROWS,
  "rpc/public_get_online_booking_settings": { customer_cancel: { enabled: false } },
  organizations: ORGS,
  branches: BRANCHES,
  branch_working_hours: HOURS,
  rooms: ROOMS,
  branch_service_links: LINKS,
};

export const SCENARIOS: Record<string, { scope: boolean; replies: Scenario }> = {
  "scope off: org-wide list only": { scope: false, replies: FULL },
  "scope on: full studio": { scope: true, replies: FULL },
  "scope on: hours read fails": { scope: true, replies: { ...FULL, branch_working_hours: null } },
  "scope on: rooms read fails": { scope: true, replies: { ...FULL, rooms: null } },
  "scope on: links read fails": { scope: true, replies: { ...FULL, branch_service_links: null } },
  "scope on: no links at all": { scope: true, replies: { ...FULL, branch_service_links: [] } },
  "scope on: org not found": { scope: true, replies: { ...FULL, organizations: [] } },
  "scope on: org read fails": { scope: true, replies: { ...FULL, organizations: null } },
  "scope on: no active branches": { scope: true, replies: { ...FULL, branches: [] } },
  "scope on: rooms off for the industry": {
    scope: true,
    replies: { ...FULL, organizations: [{ id: ORG_ID, industries: [{ enable_rooms: false }] }], rooms: [] },
  },
  "scope on: no branch bookable (pool falls back to all)": { scope: true, replies: { ...FULL, rooms: [] } },
  "scope on: narrowing empties the list (kept org-wide)": {
    scope: true,
    replies: {
      ...FULL,
      branches: [{ ...BRANCHES[1], excluded_service_categories: ["Massage", "Hair", "Facial", "Body", "Other"] }],
    },
  },
  "rpc fails": { scope: true, replies: { ...FULL, "rpc/public_get_bookable_services": null } },
  "rpc returns no services": { scope: true, replies: { ...FULL, "rpc/public_get_bookable_services": [] } },
  "rpc returns garbage": { scope: true, replies: { ...FULL, "rpc/public_get_bookable_services": { error: "x" } } },
};

/** The path a request was for, after /rest/v1/ and before any query string. */
export function restPath(url: string): string {
  return url.split("/rest/v1/")[1]!.split("?")[0]!;
}

/** A fetch stand-in that answers from a scenario, optionally after a per-path delay. */
export function scenarioFetch(replies: Scenario, delayMs: Record<string, number> = {}) {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const path = restPath(String(input));
    const ms = delayMs[path] ?? 0;
    if (ms) await new Promise((r) => setTimeout(r, ms));
    if (!(path in replies)) throw new Error(`unexpected read: ${path}`);
    const body = replies[path];
    return body === null ? new Response("{}", { status: 500 }) : new Response(JSON.stringify(body), { status: 200 });
  };
}
