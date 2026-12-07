import { describe, expect, it } from "vitest";
import { branchMissing, initialBranch, needsLocationStep } from "./engine-branches";

describe("single-branch vs multi-branch org", () => {
  const a = { id: "a" };
  const b = { id: "b" };

  it("single branch: auto-selected, no location step", () => {
    expect(initialBranch([a])).toBe(a);
    expect(needsLocationStep(true, 1, true)).toBe(false);
  });

  it("multi-branch: nothing auto-selected, the customer must choose", () => {
    expect(initialBranch([a, b])).toBeNull();
    expect(needsLocationStep(true, 2, false)).toBe(true);
  });

  it("multi-branch with a choice made: no location step", () => {
    expect(needsLocationStep(true, 2, true)).toBe(false);
  });

  it("no branches (or not loaded yet): nothing chosen and no step to show", () => {
    expect(initialBranch([])).toBeNull();
    expect(needsLocationStep(true, 0, false)).toBe(false);
    expect(needsLocationStep(false, 3, false)).toBe(false);
  });
});

describe("branchMissing: when Services sends the customer back to Location (ZMKT-58)", () => {
  it("waits until the branches are known", () => {
    expect(branchMissing(false, [], "b1")).toBe(false);
    expect(branchMissing(false, ["b1"], undefined)).toBe(false);
  });
  it("no branch in the URL → Location", () => {
    expect(branchMissing(true, ["b1", "b2"], undefined)).toBe(true);
  });
  it("a stale Book link to a branch the studio no longer has → Location, not a broken page", () => {
    expect(branchMissing(true, ["b2", "b3"], "b1")).toBe(true);
  });
  it("the link's branch is still there (a second one was added) → stays on Services", () => {
    expect(branchMissing(true, ["b1", "b2"], "b1")).toBe(false);
  });
});
