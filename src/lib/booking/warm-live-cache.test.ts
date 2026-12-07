import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: null }));

import {
  WARM_INTERVAL_MS,
  WARM_START_DELAY_MS,
  makeTicker,
  resetWarmerStarted,
  startLiveCacheWarmer,
  warmEnabled,
  warmPass,
  type WarmDeps,
} from "./warm-live-cache";

function deps(over: Partial<WarmDeps> = {}) {
  const calls: string[] = [];
  const log = vi.fn();
  const d: WarmDeps = {
    listStudios: async () => ["a", "b", "c"],
    refreshServices: async (s) => (calls.push(`services:${s}`), { services: [] }),
    refreshStatus: async (s) => (calls.push(`status:${s}`), { status: "live" }),
    log,
    ...over,
  };
  return { d, calls, log };
}

beforeEach(() => {
  vi.useFakeTimers();
  resetWarmerStarted();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("warm pass (ZMKT-53)", () => {
  it("refreshes each connected studio exactly once, one after another, and logs one line", async () => {
    let active = 0;
    let maxActive = 0;
    const slow = async <T,>(v: T) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return v;
    };
    const { d, calls, log } = deps();
    const inner = { s: d.refreshServices, st: d.refreshStatus };
    d.refreshServices = (s) => slow(null).then(() => inner.s(s));
    d.refreshStatus = (s) => slow(null).then(() => inner.st(s));

    const p = warmPass(d);
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toEqual({ studios: 3, ok: 3, failed: 0 });
    expect(calls).toEqual(["services:a", "status:a", "services:b", "status:b", "services:c", "status:c"]);
    expect(maxActive).toBe(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toMatch(/^\[warm\] studios=3 ok=3 failed=0 ms=\d+$/);
  });

  it("a failure in one studio doesn't stop the others", async () => {
    const { d, calls, log } = deps({
      refreshServices: async (s) => {
        if (s === "a") throw new Error("boom");
        return s === "b" ? null : { services: [] }; // b: a failed (null) read
      },
      refreshStatus: async (s) => (calls.push(`status:${s}`), { status: s === "c" ? "live" : "error" }),
    });
    expect(await warmPass(d)).toEqual({ studios: 3, ok: 1, failed: 2 });
    expect(calls).toEqual(["status:b", "status:c"]);
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      "[warm] a failed: boom",
      expect.stringMatching(/^\[warm\] studios=3 ok=1 failed=2 ms=\d+$/),
    ]);
  });

  it("a failed studio list is logged, and the pass still ends with its line", async () => {
    const { d, log } = deps({ listStudios: async () => Promise.reject(new Error("db down")) });
    expect(await warmPass(d)).toEqual({ studios: 0, ok: 0, failed: 0 });
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      "[warm] could not list studios: db down",
      expect.stringMatching(/^\[warm\] studios=0 ok=0 failed=0/),
    ]);
  });

  it("an overlapping tick is skipped", async () => {
    let release!: () => void;
    const listStudios = vi.fn(() => new Promise<string[]>((r) => (release = () => r([]))));
    const tick = makeTicker(deps({ listStudios }).d);
    const first = tick();
    await tick(); // the first pass is still running: skipped
    expect(listStudios).toHaveBeenCalledTimes(1);
    release();
    await first;
    const third = tick(); // finished: the next one runs
    expect(listStudios).toHaveBeenCalledTimes(2);
    release();
    await third;
  });
});

describe("starting the warm-up", () => {
  const prod = { NODE_ENV: "production" } as NodeJS.ProcessEnv;

  it("runs once after a short delay, then every 4 minutes; a second start does nothing", async () => {
    const listStudios = vi.fn(async () => []);
    const { d } = deps({ listStudios });
    expect(startLiveCacheWarmer(d, prod)).toBe(true);
    expect(startLiveCacheWarmer(d, prod)).toBe(false); // guard: no second timer
    await vi.advanceTimersByTimeAsync(WARM_START_DELAY_MS);
    expect(listStudios).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(WARM_INTERVAL_MS);
    expect(listStudios).toHaveBeenCalledTimes(2);
    vi.clearAllTimers();
  });

  it("is on by default in production only, can be switched, and never runs during next build", () => {
    expect(warmEnabled(prod)).toBe(true);
    // deploy.yml writes WARM_LIVE_CACHE= when the repo variable is unset: that must mean the default.
    expect(warmEnabled({ NODE_ENV: "production", WARM_LIVE_CACHE: "" } as NodeJS.ProcessEnv)).toBe(true);
    expect(warmEnabled({ NODE_ENV: "development", WARM_LIVE_CACHE: "" } as NodeJS.ProcessEnv)).toBe(false);
    expect(warmEnabled({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe(false);
    expect(warmEnabled({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBe(false);
    expect(warmEnabled({ NODE_ENV: "development", WARM_LIVE_CACHE: "on" } as NodeJS.ProcessEnv)).toBe(true);
    expect(warmEnabled({ NODE_ENV: "production", WARM_LIVE_CACHE: "off" } as NodeJS.ProcessEnv)).toBe(false);
    expect(warmEnabled({ ...prod, NEXT_PHASE: "phase-production-build" } as NodeJS.ProcessEnv)).toBe(false);
    expect(startLiveCacheWarmer(deps().d, { NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe(false);
  });
});
