import { describe, expect, it, vi } from "vitest";
import { formatTimingLine, startTiming } from "./timing";

describe("formatTimingLine", () => {
  it("renders steps, notes and total on one line", () => {
    expect(
      formatTimingLine("studio", "nuad", [{ step: "getProvider", ms: 12.4 }, { step: "status", ms: 340.6, note: "miss" }], 1312.2),
    ).toBe("[timing] studio slug=nuad getProvider=12ms status=341ms(miss) total=1312ms");
  });
  it("works with no steps", () => {
    expect(formatTimingLine("book", "x", [], 5)).toBe("[timing] book slug=x total=5ms");
  });
});

describe("startTiming", () => {
  it("returns the result, logs once, and still logs when a step throws", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const t = startTiming("studio", "nuad");
    expect(await t.time("a", async () => 7, "hit")).toBe(7);
    await expect(t.time("b", async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    t.flush();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0][0]).toMatch(/^\[timing\] studio slug=nuad a=\d+ms\(hit\) b=\d+ms total=\d+ms$/);
    log.mockRestore();
  });
});
