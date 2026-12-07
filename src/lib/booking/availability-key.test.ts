import { describe, expect, it, vi } from "vitest";

vi.mock("./engine-client", () => ({ getEngineClient: () => null }));
import { availabilityKeyFor, availabilityMatches } from "./use-engine-booking";

/** ZMKT-52: availability belongs to branch + service + duration; times are never computed from another one's read. */
describe("availability key", () => {
  it("no branch or no service yet → nothing to read", () => {
    expect(availabilityKeyFor(null, "s1", 45)).toBeNull();
    expect(availabilityKeyFor("b1", null, 45)).toBeNull();
  });

  it("changes with the service, the duration and the branch (each a new read)", () => {
    const k = availabilityKeyFor("b1", "s1", 45);
    expect(availabilityKeyFor("b1", "s2", 45)).not.toBe(k);
    expect(availabilityKeyFor("b1", "s1", 60)).not.toBe(k);
    expect(availabilityKeyFor("b2", "s1", 45)).not.toBe(k);
  });

  it("has no date in it: choosing another day is the same key, so no new read", () => {
    expect(availabilityKeyFor("b1", "s1", 45)).toBe(availabilityKeyFor("b1", "s1", 45));
    expect(availabilityKeyFor.length).toBe(3);
  });

  it("a read made for another service never counts as loaded", () => {
    const loadedForS1 = availabilityKeyFor("b1", "s1", 45);
    expect(availabilityMatches(availabilityKeyFor("b1", "s1", 45), loadedForS1)).toBe(true);
    expect(availabilityMatches(availabilityKeyFor("b1", "s2", 45), loadedForS1)).toBe(false);
    expect(availabilityMatches(availabilityKeyFor("b1", "s1", 60), loadedForS1)).toBe(false);
    expect(availabilityMatches(null, null)).toBe(false);
  });
});
