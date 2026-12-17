import { describe, expect, it } from "vitest";
import { createReloader } from "./history-reload";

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
    const first = reload(() => reads.shift()!, (s) => applied.push(s), () => true);
    const second = reload(() => reads.shift()!, (s) => applied.push(s), () => true);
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
    expect(await reload(async () => answers.shift() ?? null, (s) => applied.push(s), () => true)).toBe(true);
    expect(applied).toEqual([{ n: 1 }]);

    expect(await reload(async () => null, (s) => applied.push(s), () => true)).toBe(false);
    expect(applied).toHaveLength(1);
  });

  it("a snapshot for a user who has since changed is dropped", async () => {
    const applied: unknown[] = [];
    await createReloader()(async () => ({ n: 1 }), (s) => applied.push(s), () => false);
    expect(applied).toEqual([]);
  });
});
