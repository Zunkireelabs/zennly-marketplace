import { describe, expect, it } from "vitest";
import { createReloader, reloadStudios } from "./history-reload";

type Snap = { n: number };
const later = <T>() => {
  let resolve!: (v: T) => void;
  const p = new Promise<T>((r) => (resolve = r));
  return { p, resolve };
};

describe("reloading the account's bookings (ZMKT-125, CodeRabbit F5)", () => {
  it("an older snapshot that lands after a newer one is dropped", async () => {
    const a = later<Snap | null>();
    const b = later<Snap | null>();
    const reads = [a.p, b.p];
    const applied: unknown[] = [];
    const reload = createReloader();
    const first = reload(() => reads.shift()!, (s) => applied.push(s), () => true, () => true);
    const second = reload(() => reads.shift()!, (s) => applied.push(s), () => true, () => true);
    b.resolve({ n: 2 });
    await second;
    a.resolve({ n: 1 });
    await first;
    expect(applied).toEqual([{ n: 2 }]);
  });

  it("a failed read is tried once more; it reports whether the list caught up", async () => {
    const answers: (Snap | null)[] = [null, { n: 1 }];
    const applied: unknown[] = [];
    const reload = createReloader();
    expect(await reload(async () => answers.shift() ?? null, (s) => applied.push(s), () => true, () => true)).toBe(true);
    expect(applied).toEqual([{ n: 1 }]);

    expect(await reload(async () => null, (s) => applied.push(s), () => true, () => true)).toBe(false);
    expect(applied).toHaveLength(1);
  });

  it("a snapshot for a user who has since changed is dropped", async () => {
    const applied: unknown[] = [];
    await createReloader()(async () => ({ n: 1 }), (s) => applied.push(s), () => false, () => true);
    expect(applied).toEqual([]);
  });

  // The cases below are round 2 (CodeRabbit on 4185c59 + QE).
  const done = () => true;
  const mk = () => {
    const applied: Snap[] = [];
    return { applied, apply: (s: Snap) => applied.push(s) };
  };

  it("R1: a usable older answer still applies when the newer call then fails both reads", async () => {
    const a = later<Snap | null>();
    const { applied, apply } = mk();
    const reload = createReloader();
    const first = reload(() => a.p, apply, () => true, done);
    const second = await reload(async () => null, apply, () => true, done);
    expect(second).toBe(false);
    a.resolve({ n: 1 });
    expect(await first).toBe(true);
    expect(applied).toEqual([{ n: 1 }]);
  });

  it("R2: a reachable:false studio is not a refresh - tried once more, usable data applied each time, true only when complete", async () => {
    type H = Record<string, { reachable: boolean }>;
    const complete = (h: H) => Object.values(h).every((x) => x.reachable);
    const applied: H[] = [];
    const answers: H[] = [{ a: { reachable: true }, b: { reachable: false } }, { a: { reachable: true }, b: { reachable: true } }];
    expect(await createReloader()(async () => answers.shift()!, (h) => applied.push(h), () => true, complete)).toBe(true);
    expect(applied).toHaveLength(2);

    const stuck: H = { a: { reachable: true }, b: { reachable: false } };
    const again: H[] = [];
    expect(await createReloader()(async () => stuck, (h) => again.push(h), () => true, complete)).toBe(false);
    expect(again).toHaveLength(2);
  });

  it("(a) tries exactly twice, not three times", async () => {
    let reads = 0;
    await createReloader()(async () => (reads++, null), () => {}, () => true, done);
    expect(reads).toBe(2);
  });

  it("(b) a read that throws is caught and tried again", async () => {
    const { applied, apply } = mk();
    const answers = [() => Promise.reject(new Error("network")), () => Promise.resolve({ n: 7 })];
    expect(await createReloader()(() => answers.shift()!(), apply, () => true, done)).toBe(true);
    expect(applied).toEqual([{ n: 7 }]);
  });

  it("(c) a call whose answer arrives after a newer call applied returns true (the newer call owns the result) and applies nothing", async () => {
    const a = later<Snap | null>();
    const { applied, apply } = mk();
    const reload = createReloader();
    const first = reload(() => a.p, apply, () => true, done);
    await reload(async () => ({ n: 2 }), apply, () => true, done);
    a.resolve({ n: 1 });
    expect(await first).toBe(true);
    expect(applied).toEqual([{ n: 2 }]);
  });

  // Round 3 (CodeRabbit on 260de1f).
  it("R3a: the retry reads only the studios that did not come back; a refreshed studio keeps its first-read rows", async () => {
    type S = { reachable: boolean; rows: number };
    const asked: string[][] = [];
    const replies: Record<string, S>[] = [
      { a: { reachable: true, rows: 3 }, b: { reachable: false, rows: 0 } },
      // If A were asked again it would come back partial (one verified email answered); B is fine now.
      { a: { reachable: true, rows: 1 }, b: { reachable: true, rows: 2 } },
    ];
    let state: Record<string, S> | null = { a: { reachable: true, rows: 9 }, b: { reachable: true, rows: 9 } };
    const ok = await reloadStudios(
      createReloader(),
      ["a", "b"],
      // Like the server: answers only the studios it was asked about.
      async (slugs) => (asked.push(slugs), Object.fromEntries(Object.entries(replies.shift()!).filter(([k]) => slugs.includes(k)))),
      (update) => (state = update(state)),
      () => true
    );
    expect(ok).toBe(true);
    expect(asked).toEqual([["a", "b"], ["b"]]);
    expect(state).toEqual({ a: { reachable: true, rows: 3 }, b: { reachable: true, rows: 2 } });
  });

  it("R3b: a call whose answer is dropped reports what the newer call really ended with, not true", async () => {
    type H = Record<string, { reachable: boolean }>;
    const complete = (h: H) => Object.values(h).every((x) => x.reachable);
    const partial: H = { a: { reachable: true }, b: { reachable: false } };
    const a = later<H | null>();
    const applied: H[] = [];
    const reload = createReloader();
    const first = reload(() => a.p, (h) => applied.push(h), () => true, complete);
    const second = reload(async () => partial, (h) => applied.push(h), () => true, complete);
    expect(await second).toBe(false); // newer call applied twice, still incomplete
    a.resolve({ a: { reachable: true }, b: { reachable: true } });
    expect(await first).toBe(false); // its answer was dropped; it must not claim the refresh worked
    expect(applied).toEqual([partial, partial]);
  });

  it("R3b: a dropped call follows the newer call when that one does complete", async () => {
    const a = later<Snap | null>();
    const reload = createReloader();
    const first = reload(() => a.p, () => {}, () => true, done);
    await reload(async () => ({ n: 2 }), () => {}, () => true, done);
    a.resolve({ n: 1 });
    expect(await first).toBe(true);
  });

  it("R3b: an answer for a user who has since changed is not a successful refresh", async () => {
    expect(await createReloader()(async () => ({ n: 1 }), () => {}, () => false, () => true)).toBe(false);
  });
});
