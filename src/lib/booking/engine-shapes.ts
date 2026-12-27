import type { Bookability, BranchHours } from "./engine-availability";
import { readBookableService } from "./engine-price";
import { narrowServicesToBranch, type ServiceLink } from "./engine-service-scope";

/**
 * The shapes of bookX's org, branches and services as the booking pages use them, and the pure
 * mappers from bookX rows. Pure (no client, no "use client"), so the browser reads (engine-data.ts)
 * and the server's cached read (engine-live-services.ts) build exactly the same objects (ZMKT-55).
 */

export type EngineOrg = {
  id: string;
  name: string;
  currency: string;
  enableRooms: boolean;
  enableStaffGender: boolean;
  showStaffSelection: boolean;
  /** Show a professional's rating only when the studio has turned this on (the RPC returns it either way). */
  enableStaffRatings: boolean;
  staffLabel: string;
};

export type EngineBranch = {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  /** The studio's own Google Maps link for this branch (branches.maps_url), or null. Use branchDirectionsUrl, which checks it. */
  mapsUrl: string | null;
  /** The branch's photo in book-spa (branches.photo_url), or null. */
  photoUrl: string | null;
  isActive: boolean;
  openTime: string | null;
  closeTime: string | null;
  onlineBookingCapacity: number | null;
  advanceBookingDays: number | null;
};

export type EngineService = {
  id: string;
  name: string;
  durationMinutes: number;
  /** What book-spa charges with no staff chosen (effective_price_npr). See engine-price.ts. */
  priceNpr: number;
  description: string | null;
  category: string;
  isCombo: boolean;
};

/** The columns the browser reads, and the server's seed read reads too (no others). */
// Only the two switches we use, never the whole settings object: this reply reaches every browser (ZMKT-188).
export const ORG_SELECT =
  "id,name,currency,show_staff_selection:settings->show_staff_selection,enable_staff_ratings:settings->enable_staff_ratings,industries(enable_rooms,enable_staff_gender,staff_label)";
export const BRANCH_SELECT =
  "id,name,address,phone,maps_url,photo_url,is_active,open_time,close_time,online_booking_capacity,advance_booking_days";

type Industry = { enable_rooms?: boolean | null; enable_staff_gender?: boolean | null; staff_label?: string | null };

export function toEngineOrg(row: Record<string, unknown>): EngineOrg {
  const industries = row.industries as Industry | Industry[] | null | undefined;
  const industry = Array.isArray(industries) ? industries[0] : industries;
  return {
    id: row.id as string,
    name: row.name as string,
    currency: row.currency as string,
    enableRooms: industry?.enable_rooms !== false,
    enableStaffGender: industry?.enable_staff_gender !== false,
    showStaffSelection: row.show_staff_selection === true,
    enableStaffRatings: row.enable_staff_ratings === true,
    staffLabel: industry?.staff_label || "Therapist",
  };
}

export function toEngineBranch(b: Record<string, unknown>): EngineBranch {
  return {
    id: b.id as string,
    name: b.name as string,
    address: (b.address ?? null) as string | null,
    phone: (b.phone ?? null) as string | null,
    mapsUrl: typeof b.maps_url === "string" && b.maps_url.trim() ? b.maps_url.trim() : null,
    photoUrl: typeof b.photo_url === "string" && b.photo_url ? b.photo_url : null,
    isActive: b.is_active as boolean,
    openTime: (b.open_time ?? null) as string | null,
    closeTime: (b.close_time ?? null) as string | null,
    onlineBookingCapacity: (b.online_booking_capacity ?? null) as number | null,
    advanceBookingDays: (b.advance_booking_days ?? null) as number | null,
  };
}

export function toEngineService(row: Record<string, unknown>): EngineService {
  const r = readBookableService(row);
  return {
    id: r.id,
    name: String(row.name),
    durationMinutes: r.durationMinutes,
    priceNpr: r.price,
    description: r.description,
    category: r.category,
    isCombo: r.isCombo,
  };
}

/**
 * What one branch offers online, from the org-wide list: minus its excluded categories, then minus
 * services linked only to other branches. No links read (null) or none at all keeps the list after
 * categories. The ONE body behind both the browser read (fetchEngineBranchServices) and the
 * server seed (servicesForBranch).
 */
export function branchServices(
  all: readonly EngineService[],
  excludedCategories: readonly string[],
  links: readonly ServiceLink[] | null,
  branchId: string
): EngineService[] {
  if (all.length === 0) return [];
  const afterCategories = narrowServicesToBranch(all, excludedCategories, null, branchId);
  if (afterCategories.length === 0 || !links || links.length === 0) return afterCategories;
  return narrowServicesToBranch(afterCategories, [], links, branchId);
}

/**
 * ZMKT-55: what the booking pages would otherwise fetch from the browser before showing anything
 * (org → branches → services → links), read on the server by the same cached read as the studio
 * page (ZMKT-53, at most 5 minutes old). Availability is never part of it: that stays live.
 */
export type EngineSeed = {
  org: EngineOrg;
  branches: EngineBranch[];
  excludedByBranch: Record<string, string[]>;
  services: EngineService[];
  links: ServiceLink[] | null;
  /**
   * ZMKT-59: each branch's hours and whether it can take online bookings, from the same server read
   * (branch_working_hours, branches open/close, rooms), so the location list needs no per-branch
   * reads from the browser. null when hours or rooms couldn't be read: the browser reads them then.
   */
  branchInfo: Record<string, { hours: BranchHours; bookability: Bookability }> | null;
};

export function servicesForBranch(seed: EngineSeed, branchId: string): EngineService[] {
  return branchServices(seed.services, seed.excludedByBranch[branchId] ?? [], seed.links, branchId);
}

/** The seed, unless the URL names a branch it doesn't have (then null: read fresh from the browser). */
export function seedFor(seed: EngineSeed | null, branchId: string | undefined): EngineSeed | null {
  if (!seed || !branchId) return seed;
  return seed.branches.some((b) => b.id === branchId) ? seed : null;
}
