import { describe, expect, it } from "vitest";
import { clampDescription } from "./description";

describe("clampDescription", () => {
  it("leaves a short description alone", () => expect(clampDescription("Short one.")).toBe("Short one."));
  it("cuts at a word, never above the limit", () => {
    const out = clampDescription("word ".repeat(60), 160);
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/wor…$/);
  });
  it("collapses stray whitespace", () => expect(clampDescription("a\n  b")).toBe("a b"));
});
