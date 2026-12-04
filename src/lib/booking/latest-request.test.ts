import { describe, expect, it } from "vitest";
import { createLatestRequest } from "./latest-request";

describe("last request wins", () => {
  it("a slow answer for service A is dropped once service B was asked for", () => {
    const g = createLatestRequest();
    const a = g.begin();
    const b = g.begin();
    expect(g.isLatest(a)).toBe(false); // A lands after B started: ignored
    expect(g.isLatest(b)).toBe(true);
  });
  it("the latest answer is used even if it lands first, and an older one landing later is still dropped", () => {
    const g = createLatestRequest();
    const a = g.begin();
    const b = g.begin();
    const applied: string[] = [];
    if (g.isLatest(b)) applied.push("B");
    if (g.isLatest(a)) applied.push("A");
    expect(applied).toEqual(["B"]);
  });
  it("a branch change drops everything in flight", () => {
    const g = createLatestRequest();
    const a = g.begin();
    g.invalidate();
    expect(g.isLatest(a)).toBe(false);
    expect(g.isLatest(g.begin())).toBe(true);
  });
  it("each kind of request has its own guard, so a staff request never cancels a headcount request", () => {
    const staff = createLatestRequest();
    const headcount = createLatestRequest();
    const h = headcount.begin();
    staff.begin();
    staff.begin();
    expect(headcount.isLatest(h)).toBe(true);
  });
});
