import type { BranchHours } from "./engine-availability";
import type { EngineBranch } from "./engine-shapes";

/** ZMKT-141: what bookX says about one branch, for the branch pages. All of it comes from the live read, none from a copy kept here. */
export type BranchFacts = { address: string | null; phone: string | null; mapsUrl: string | null; hours: BranchHours | null };

/**
 * The branch's bookX details from the live read: the one with this id, or for a one-outlet studio
 * (no id) its only branch. null when the read failed or the branch isn't there, and the page then
 * shows none of these fields.
 */
export function branchFacts(details: { branch: EngineBranch; hours: BranchHours | null }[] | null | undefined, id?: string): BranchFacts | null {
  const found = id ? details?.find((d) => d.branch.id === id) : details?.length === 1 ? details[0] : undefined;
  if (!found) return null;
  const { address, phone, mapsUrl } = found.branch;
  return { address, phone, mapsUrl, hours: found.hours };
}
