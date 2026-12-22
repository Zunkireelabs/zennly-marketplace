import { describe, expect, it } from "vitest";
import { branchFacts } from "./branch-facts";
import type { EngineBranch } from "./engine-shapes";

const branch = (id: string, over: Partial<EngineBranch> = {}): EngineBranch => ({
  id,
  name: id,
  address: `${id} Road`,
  phone: "+977-1",
  mapsUrl: null,
  photoUrl: null,
  isActive: true,
  openTime: null,
  closeTime: null,
  onlineBookingCapacity: null,
  advanceBookingDays: null,
  ...over,
});
const hours = { weekly: [], openTime: "10:00:00", closeTime: "19:00:00" };
const details = [
  { branch: branch("a", { mapsUrl: "https://share.google/x" }), hours },
  { branch: branch("b"), hours: null },
];

describe("branchFacts (ZMKT-141)", () => {
  it("matches the branch by id and carries address, phone, Map link and hours", () => {
    expect(branchFacts(details, "a")).toEqual({ address: "a Road", phone: "+977-1", mapsUrl: "https://share.google/x", hours });
    expect(branchFacts(details, "b")?.hours).toBeNull();
  });

  it("a one-outlet studio (no id) is its only branch; with several branches and no id there is no answer", () => {
    expect(branchFacts([details[0]])?.address).toBe("a Road");
    expect(branchFacts(details)).toBeNull();
  });

  it("bookX read failed or branch not found: null, so the page shows none of these fields", () => {
    expect(branchFacts(null, "a")).toBeNull();
    expect(branchFacts(undefined)).toBeNull();
    expect(branchFacts(details, "zzz")).toBeNull();
  });
});
