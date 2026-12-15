/**
 * ZMKT-83: the picked services and who does each one, as pure state (the URL is booking-route.ts's).
 * "Any professional" is null: it carries no id, and the marketplace never picks one (A12).
 */
import { ANY_STAFF, type BookParams } from "./booking-route";

/** Chosen service by service, so no single answer covers the rows. */
export const EACH = "each";

export type PickState = {
  /** Service ids in pick order. */
  ids: readonly string[];
  /** Person per service. A removed service keeps its entry, so re-adding it brings the person back (A11). */
  who: Readonly<Record<string, string | null>>;
  /** What the Professional step chose: ANY_STAFF, EACH, or one person's id. */
  mode: string;
};

/** Who can do each service, or null / undefined while that list is not known. */
export type EligibleFor = (serviceId: string) => readonly string[] | null | undefined;

export function pickRows(s: PickState): { serviceId: string; personId: string | null }[] {
  return s.ids.map((serviceId) => ({ serviceId, personId: s.who[serviceId] ?? null }));
}

export function picksFromParams(params: Pick<BookParams, "service" | "staff">): PickState {
  const ids = params.service ? params.service.split(",") : [];
  const staff = params.staff ? params.staff.split(",") : [];
  const at = (i: number) => (staff.length === 1 ? staff[0] : staff[i]) ?? ANY_STAFF;
  const who = Object.fromEntries(ids.map((id, i) => [id, at(i) === ANY_STAFF ? null : at(i)]));
  const same = ids.every((_, i) => at(i) === at(0));
  return { ids, who, mode: same ? at(0) : EACH };
}

/** The URL values: one staff value when every row agrees, else one per service. One service is today's URL. */
export function picksToParams(s: PickState): { service?: string; staff?: string } {
  const staff = pickRows(s).map((r) => r.personId ?? ANY_STAFF);
  if (staff.length === 0) return {};
  return { service: s.ids.join(","), staff: staff.every((v) => v === staff[0]) ? staff[0] : staff.join(",") };
}

/** A1, A21: no more picks than the studio takes. max null = not read yet, so nothing is cut. */
export function limitPicks(params: BookParams, max: number | null): BookParams {
  const ids = params.service?.split(",") ?? [];
  if (max === null || ids.length <= max) return params;
  const staff = params.staff?.split(",");
  return {
    ...params,
    service: ids.slice(0, max).join(","),
    staff: staff && staff.length > 1 ? staff.slice(0, max).join(",") : params.staff,
  };
}

/** Earlier picks stay. One person chosen for everything takes the new service too, unless they don't do it. */
export function addPick(s: PickState, serviceId: string, eligible?: readonly string[] | null): PickState {
  if (s.ids.includes(serviceId)) return s;
  const ids = [...s.ids, serviceId];
  if (s.mode === EACH) return { ...s, ids };
  if (s.mode === ANY_STAFF) return { ...s, ids, who: { ...s.who, [serviceId]: null } };
  const does = !eligible || eligible.includes(s.mode);
  return { ids, who: { ...s.who, [serviceId]: does ? s.mode : null }, mode: does ? s.mode : EACH };
}

export function removePick(s: PickState, serviceId: string): PickState {
  return { ...s, ids: s.ids.filter((id) => id !== serviceId) };
}

/** The "Any professional" card (null) or one person's card. */
export function chooseForAll(s: PickState, personId: string | null): PickState {
  return { ...s, who: { ...s.who, ...Object.fromEntries(s.ids.map((id) => [id, personId])) }, mode: personId ?? ANY_STAFF };
}

/** The "Choose a person for each service" card. */
export function chooseEach(s: PickState): PickState {
  return { ...s, mode: EACH };
}

/** One row's sheet. */
export function chooseFor(s: PickState, serviceId: string, personId: string | null): PickState {
  const next = { ...s, who: { ...s.who, [serviceId]: personId } };
  const values = new Set(pickRows(next).map((r) => r.personId ?? ANY_STAFF));
  return { ...next, mode: values.size === 1 && s.mode !== EACH ? [...values][0] : EACH };
}

/** Once the lists are in: a row whose person can't do its service becomes Any. Same object when nothing changes. */
export function dropIneligible(s: PickState, eligibleFor: EligibleFor): PickState {
  const bad = pickRows(s).filter((r) => {
    const list = eligibleFor(r.serviceId);
    return r.personId !== null && list && !list.includes(r.personId);
  });
  if (bad.length === 0) return s;
  return { ...s, who: { ...s.who, ...Object.fromEntries(bad.map((r) => [r.serviceId, null])) }, mode: EACH };
}

/** The people who can do ALL picked services (A8), in the first list's order. */
export function doesAll(lists: readonly (readonly string[])[]): string[] {
  return (lists[0] ?? []).filter((id) => lists.every((l) => l.includes(id)));
}

/** A7, A18: no step with staff choice off, or one service that fewer than 2 people can do. */
export function hasProfessionalStep(staffChoiceOn: boolean, serviceCount: number, eligibleForFirst?: readonly string[] | null): boolean {
  return staffChoiceOn && (serviceCount >= 2 || (serviceCount === 1 && (eligibleForFirst?.length ?? 2) >= 2));
}

/** A25: can this unpicked card not be added? A combo is booked on its own. */
export function comboBlocks(pickedIds: readonly string[], serviceId: string, isCombo: (id: string) => boolean): boolean {
  return pickedIds.length > 0 && !pickedIds.includes(serviceId) && (isCombo(serviceId) || pickedIds.some(isCombo));
}
