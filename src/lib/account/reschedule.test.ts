import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { splitAppointments } from "./appointments";
import { backToTimes, bookedRows, bookedTotal, createMoveStore, createMover, findVisit, insideCutoff, newPrices, refusalLine, rescheduleInfoOf, startDay, startsOf, type MoveInput } from "./reschedule";
import type { LookupResult, LookupRow } from "./studio-lookup";

const row = (over: LookupRow = {}): LookupRow => ({
  booking_number: "ZB-1",
  visit_id: "v1",
  service_id: "s1",
  service_name_snapshot: "Brow Lamination",
  therapist_id: "t1",
  therapist_name_snapshot: "Anita Gurung",
  date: "2099-12-18",
  start_time: "14:00:00",
  end_time: "15:00:00",
  final_amount: 2500,
  status: "confirmed",
  branch: { id: "b1", phone: "9800000000" },
  ...over,
});
const result = (bookings: LookupRow[]): LookupResult => ({ found: true, reachable: true, complete: true, bookings, membership: null, packages: [], vouchers: [], totalVisits: 0, referralEarnings: 0 });
const NOW = new Date("2099-12-10T00:00:00Z");
const visitOf = (bookings: LookupRow[]) => splitAppointments([{ slug: "sami", bookings }], NOW).upcoming[0];

describe("reading the booking (ZMKT-125)", () => {
  it("finds the visit by any of its booking numbers, upcoming or not; unreachable or unknown is null", () => {
    const r = result([row(), row({ booking_number: "ZB-2", date: "2000-01-01", visit_id: "old" })]);
    expect(findVisit(r, "sami", "ZB-1", NOW)?.upcoming).toBe(true);
    expect(findVisit(r, "sami", "ZB-2", NOW)?.upcoming).toBe(false);
    expect(findVisit(r, "sami", "ZB-9", NOW)).toBeNull();
    expect(findVisit({ ...r, reachable: false }, "sami", "ZB-1", NOW)).toBeNull();
    expect(findVisit(undefined, "sami", "ZB-1", NOW)).toBeNull();
  });

  it("reads rows, the minutes between start and end, and the total (null when a price is missing)", () => {
    const rows = bookedRows(visitOf([row()]));
    expect(rows[0]).toMatchObject({ serviceId: "s1", minutes: 60, personId: "t1", personName: "Anita Gurung", price: 2500, start: "14:00" });
    expect(bookedTotal(rows)).toBe(2500);
    expect(bookedTotal(bookedRows(visitOf([row({ final_amount: null })])))).toBeNull();
  });

  it("mode: bookX's answer is used, but two or more open services are always date_time_only; no answer = derived", () => {
    const answer = { can_reschedule: true, reason: null, deadline: "2099-12-18T02:00:00+05:45", mode: "full", moves_left: 2 };
    const one = rescheduleInfoOf(visitOf([row({ reschedule: answer })]));
    expect(one).toMatchObject({ allowed: true, known: true, mode: "full", movesLeft: 2, cutoffHours: 12, branchId: "b1", phone: "9800000000" });
    const two = rescheduleInfoOf(visitOf([row({ reschedule: answer }), row({ booking_number: "ZB-2", start_time: "15:00:00", end_time: "16:00:00" })]));
    expect(two.mode).toBe("date_time_only");
    expect(rescheduleInfoOf(visitOf([row({ reschedule: { ...answer, mode: "date_time_only" } })])).mode).toBe("date_time_only");
    const none = rescheduleInfoOf(visitOf([row()]));
    expect(none).toMatchObject({ allowed: true, known: false, mode: "full", movesLeft: null, cutoffHours: null });
    expect(rescheduleInfoOf(visitOf([row({ reschedule: { can_reschedule: false, reason: "PAID", mode: "full" } })]))).toMatchObject({ allowed: false, reason: "PAID" });
  });

  it("the cut-off: inside means fewer hours away than the studio's hours; 0 or unknown never warns", () => {
    const now = new Date("2099-12-17T18:15:00Z"); // 2099-12-18 00:00 Kathmandu
    expect(insideCutoff("2099-12-18", "09:00", 12, now)).toBe(true);
    expect(insideCutoff("2099-12-18", "12:00", 12, now)).toBe(false);
    expect(insideCutoff("2099-12-18", "09:00", 0, now)).toBe(false);
    expect(insideCutoff("2099-12-18", "09:00", null, now)).toBe(false);
  });

  it("expected starts: one per open service, and nothing when one can't be read", () => {
    expect(startsOf(visitOf([row()]))).toEqual(["2099-12-18T14:00"]);
    expect(startsOf(visitOf([row({ start_time: "" })]))).toBeUndefined();
  });

  it("every refusal has a line of its own", () => {
    for (const c of ["TOO_LATE", "PAID", "MOVE_LIMIT", "RESCHEDULE_OFF", "LOCKED", "STARTED", "ALREADY_CANCELLED", "NOT_UPCOMING", "DATE_TIME_ONLY"]) expect(refusalLine(c, 12)).not.toBe(refusalLine("???", 12));
    expect(refusalLine("TOO_LATE", 12)).toContain("12 hours");
  });
});

const ask = (over: Partial<MoveInput> = {}): MoveInput => ({
  studio: "sami",
  bookingNumber: "ZB-1",
  newDate: "2099-12-19",
  newStart: "11:30",
  professionalId: "t1",
  expectedPrice: 2500,
  expectedStarts: ["2099-12-18T14:00"],
  ...over,
});
const moved = { bookingNumber: "ZB-9", previousBookingNumber: "ZB-1", start: "2099-12-19T11:30:00+05:45", end: "2099-12-19T12:30:00+05:45", professional: { id: "t1", name: "Anita Gurung" }, services: [], price: { old: 2500, new: 2500, changed: false }, movesLeft: 1, replayed: false };

function setup(replies: (() => { status?: number; body?: unknown } | "throw")[]) {
  const sent: { key: string; expectedPrice: number }[] = [];
  let i = 0;
  const f = vi.fn(async (_u: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    const r = replies[Math.min(i++, replies.length - 1)]();
    if (r === "throw") throw new Error("offline");
    return { status: r.status ?? 200, json: async () => r.body } as Response;
  });
  let n = 0;
  return { mover: createMover(() => `key-${++n}`, f as unknown as typeof fetch), sent, f };
}

describe("sending a move (ZMKT-125 AC5, AC7)", () => {
  it("a double tap sends one move, and both taps get the one answer", async () => {
    const { mover, f } = setup([() => ({ body: { ok: true, moved } })]);
    const [a, b] = await Promise.all([mover.move(ask()), mover.move(ask())]);
    expect(f).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(a.kind).toBe("moved");
  });

  it("an answer we never got keeps the key: the retry of the same ask is the same attempt", async () => {
    const { mover, sent } = setup([() => "throw", () => ({ body: { ok: true, moved } })]);
    expect((await mover.move(ask())).kind).toBe("unconfirmed");
    expect((await mover.move(ask())).kind).toBe("moved");
    expect(sent.map((s) => s.key)).toEqual(["key-1", "key-1"]);
  });

  it("RETRY, UNAVAILABLE and RATE_LIMITED keep the key too", async () => {
    for (const code of ["RETRY", "UNAVAILABLE", "RATE_LIMITED"]) {
      const { mover, sent } = setup([() => ({ status: 503, body: { ok: false, code } }), () => ({ body: { ok: true, moved } })]);
      expect(await mover.move(ask())).toEqual({ kind: "again", code });
      await mover.move(ask());
      expect(sent[0].key).toBe(sent[1].key);
    }
  });

  it("PRICE_CHANGED then Confirm with the new price goes with a NEW key; the refusal carries both prices", async () => {
    const { mover, sent } = setup([() => ({ body: { ok: false, code: "PRICE_CHANGED", newPrice: 3200, oldPrice: 3000 } }), () => ({ body: { ok: true, moved } })]);
    const first = await mover.move(ask({ professionalId: "t2", expectedPrice: 3000 }));
    expect(first).toMatchObject({ kind: "refused", refusal: { code: "PRICE_CHANGED", newPrice: 3200, oldPrice: 3000 } });
    expect((await mover.move(ask({ professionalId: "t2", expectedPrice: 3200 }))).kind).toBe("moved");
    expect(sent.map((s) => [s.key, s.expectedPrice])).toEqual([["key-1", 3000], ["key-2", 3200]]);
  });

  it("any definite refusal drops the key; a different ask never reuses one", async () => {
    const { mover, sent } = setup([() => ({ body: { ok: false, code: "TIME_GONE" } }), () => ({ body: { ok: false, code: "TIME_GONE" } })]);
    await mover.move(ask());
    await mover.move(ask());
    expect(sent.map((s) => s.key)).toEqual(["key-1", "key-2"]);
    const other = setup([() => "throw", () => "throw"]);
    await other.mover.move(ask());
    await other.mover.move(ask({ newStart: "12:00" }));
    expect(other.sent.map((s) => s.key)).toEqual(["key-1", "key-2"]);
  });

  it("TOO_FAR_AHEAD is a definite refusal (not unconfirmed) and drops the key (bookX ZNLY-793)", async () => {
    const { mover, sent } = setup([() => ({ body: { ok: false, code: "TOO_FAR_AHEAD" } }), () => ({ body: { ok: false, code: "TOO_FAR_AHEAD" } })]);
    expect(await mover.move(ask())).toMatchObject({ kind: "refused", refusal: { code: "TOO_FAR_AHEAD" } });
    await mover.move(ask());
    expect(sent.map((s) => s.key)).toEqual(["key-1", "key-2"]);
  });

  it("TIME_GONE and TOO_FAR_AHEAD send the customer back to the Time step; nothing else does", () => {
    expect(backToTimes("TIME_GONE")).toBe(true);
    expect(backToTimes("TOO_FAR_AHEAD")).toBe(true);
    for (const c of ["PRICE_CHANGED", "BOOKING_CHANGED", "TOO_LATE", "BAD_INPUT"]) expect(backToTimes(c)).toBe(false);
  });

  it("401 is signed out; an unknown code or a bad body may have gone through", async () => {
    expect((await setup([() => ({ status: 401, body: { ok: false } })]).mover.move(ask())).kind).toBe("signed-out");
    expect((await setup([() => ({ status: 500, body: { ok: false, code: "SURPRISE" } })]).mover.move(ask())).kind).toBe("unconfirmed");
    expect((await setup([() => ({ body: { ok: true, moved: { nope: 1 } } })]).mover.move(ask())).kind).toBe("unconfirmed");
  });

  it("sends the contract's body: action move, the key, the studio and the number", async () => {
    const { mover, sent } = setup([() => ({ body: { ok: true, moved } })]);
    await mover.move(ask());
    expect(sent[0]).toEqual({ ...ask(), action: "move", key: "key-1" });
  });
});

describe("CodeRabbit on PR #73 (ZMKT-125)", () => {
  it("F1: one starting day for the screen and the times read: the pick, else the booking's own day, never before today", () => {
    expect(startDay(undefined, "2099-12-23", "2099-12-18")).toBe("2099-12-23");
    expect(startDay("2099-12-20", "2099-12-23", "2099-12-18")).toBe("2099-12-20");
    expect(startDay("2099-12-10", "2099-12-23", "2099-12-18")).toBe("2099-12-23");
    expect(startDay(undefined, "2099-12-10", "2099-12-18")).toBe("2099-12-18");
  });

  it("F2: an unread price is shown as unknown, never as the old total; what Confirm compares falls back to the old total", () => {
    expect(newPrices(undefined, undefined, 2500)).toEqual({ shown: null, asked: 2500 });
    expect(newPrices(undefined, null, 2500)).toEqual({ shown: null, asked: 2500 });
    expect(newPrices(undefined, 3000, 2500)).toEqual({ shown: 3000, asked: 3000 });
    expect(newPrices(3200, null, 2500)).toEqual({ shown: 3200, asked: 3200 });
    expect(newPrices(undefined, 2500, 2500)).toEqual({ shown: 2500, asked: 2500 });
  });

  it("F4: a different ask for the same booking while one is out is NOT given the first one's answer, and is never sent", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const sent: { newStart: string }[] = [];
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      await gate;
      return { status: 200, json: async () => ({ ok: true, moved }) } as Response;
    });
    const mover = createMover(() => "k", f as unknown as typeof fetch);
    const first = mover.move(ask({ newStart: "11:30" }));
    expect(await mover.move(ask({ newStart: "16:00" }))).toEqual({ kind: "pending" });
    const same = mover.move(ask({ newStart: "11:30" })); // an identical retry still joins the first
    release();
    expect((await first).kind).toBe("moved");
    expect((await same).kind).toBe("moved");
    expect(sent.map((s) => s.newStart)).toEqual(["11:30"]);
    // once the first has settled, the different ask can go
    expect((await mover.move(ask({ newStart: "16:00" }))).kind).toBe("moved");
    expect(sent.map((s) => s.newStart)).toEqual(["11:30", "16:00"]);
  });
});

describe("keeping the move's answer when the customer has left (ZMKT-129)", () => {
  const rows = [{ serviceId: "s1", name: "Brow Lamination", minutes: 60, personId: "t1", personName: "Anita Gurung", price: 2500, date: "2099-12-18", start: "14:00" }];
  const ctx = { rows, studioName: "Sami's", studioImage: null };
  // A send that stays out until we say so: the customer leaves meanwhile, so nothing on screen is waiting for it.
  // Goes through the global fetch, like the page does, so the store builds its own mover.
  const pending: (() => void)[] = [];
  let replies: (() => unknown)[] = [];
  const bodies: { key: string }[] = [];
  beforeEach(() => {
    pending.length = 0;
    bodies.length = 0;
    replies = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        const reply = replies[bodies.length - 1] ?? (() => ({ ok: true, moved }));
        return new Promise<Response>((res) => pending.push(() => res({ status: 200, json: async () => reply() } as Response)));
      })
    );
  });
  afterEach(() => vi.unstubAllGlobals());
  function slowStore(reply: () => unknown = () => ({ ok: true, moved })) {
    pending.length = 0;
    bodies.length = 0;
    replies = [reply];
    return { store: createMoveStore(), release: () => pending.forEach((r) => r()) };
  }

  it("AC1/AC5: an answer that lands after leaving is kept, unseen, for that customer; the list is read again", async () => {
    const { store, release } = slowStore();
    const reload = vi.fn().mockResolvedValue(true);
    const sent = store.move("u1", ask(), ctx, reload); // the page is gone: nobody reads this result
    expect(store.get("u1")).toEqual([]);
    release();
    await sent;
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.get("u1")).toEqual([expect.objectContaining({ key: "sami:ZB-1", slug: "sami", bookingNumber: "ZB-1", seen: false, studioName: "Sami's", rows, moved })]);
  });

  it("an answer that lands while the customer is still on the page is kept as already seen: nobody is told twice", async () => {
    const { store, release } = slowStore();
    const sent = store.move("u1", ask(), { ...ctx, onScreen: () => true }, async () => true);
    release();
    await sent;
    expect(store.get("u1")[0].seen).toBe(true);
  });

  it("a different customer in the same tab has none of it", async () => {
    const { store, release } = slowStore();
    const sent = store.move("u1", ask(), ctx, async () => true);
    release();
    await sent;
    expect(store.get("u2")).toEqual([]);
    expect(store.get("")).toEqual([]);
  });

  it("shown once: seen takes it out of what a reopened link or the notice offers; dismiss removes it", async () => {
    const { store, release } = slowStore();
    const sent = store.move("u1", ask(), ctx, async () => true);
    release();
    await sent;
    store.markSeen("u1", "sami:ZB-1");
    expect(store.get("u1")[0].seen).toBe(true);
    store.dismiss("u1", "sami:ZB-1");
    expect(store.get("u1")).toEqual([]);
  });

  it("only a move that happened is kept: refused, unconfirmed and signed-out answers are not", async () => {
    for (const reply of [() => ({ ok: false, code: "TIME_GONE" }), () => "junk"]) {
      const { store, release } = slowStore(reply);
      const reload = vi.fn();
      const sent = store.move("u1", ask(), ctx, reload);
      release();
      const { out, synced } = await sent;
      expect(out.kind).not.toBe("moved");
      expect(synced).toBeNull();
      expect(reload).not.toHaveBeenCalled();
      expect(store.get("u1")).toEqual([]);
    }
  });

  it("a same-tab listener hears when the answer lands", async () => {
    const { store, release } = slowStore();
    const heard = vi.fn();
    store.subscribe(heard);
    const sent = store.move("u1", ask(), ctx, async () => true);
    release();
    await sent;
    expect(heard).toHaveBeenCalled();
  });
});

describe("ZMKT-129 round 2 (CodeRabbit on PR #77)", () => {
  const rows = [{ serviceId: "s1", name: "Brow Lamination", minutes: 60, personId: "t1", personName: "Anita Gurung", price: 2500, date: "2099-12-18", start: "14:00" }];
  const ctx = { rows, studioName: "Sami's", studioImage: null };
  const answer = (n: string) => ({ status: 200, json: async () => ({ ok: true, moved: { ...moved, bookingNumber: n } }) }) as Response;

  afterEach(() => vi.unstubAllGlobals());

  it("F4: another customer in the same tab never joins or replays a move that is out: own send, own key, own answer", async () => {
    const releases: (() => void)[] = [];
    const bodies: { key: string }[] = [];
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        const mine = `ZB-${++n}`;
        return new Promise<Response>((res) => releases.push(() => res(answer(mine))));
      })
    );
    const store = createMoveStore();
    const a = store.move("userA", ask(), ctx, async () => true);
    const b = store.move("userB", ask(), ctx, async () => true); // the same ask, while A's is out
    releases.forEach((r) => r());
    const [ra, rb] = await Promise.all([a, b]);
    expect(bodies).toHaveLength(2);
    expect(bodies[0].key).not.toBe(bodies[1].key);
    expect(ra.out).toMatchObject({ kind: "moved", moved: { bookingNumber: "ZB-1" } });
    expect(rb.out).toMatchObject({ kind: "moved", moved: { bookingNumber: "ZB-2" } });
    expect(store.get("userA")[0].moved.bookingNumber).toBe("ZB-1");
    expect(store.get("userB")[0].moved.bookingNumber).toBe("ZB-2");
  });

  it("F4: the same customer's double tap is still one send", async () => {
    const releases: (() => void)[] = [];
    const f = vi.fn(() => new Promise<Response>((res) => releases.push(() => res(answer("ZB-1")))));
    vi.stubGlobal("fetch", f);
    const store = createMoveStore();
    const a = store.move("userA", ask(), ctx, async () => true);
    const b = store.move("userA", ask(), ctx, async () => true);
    releases.forEach((r) => r());
    await Promise.all([a, b]);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("F1: when the notice is first shown, the current provider reads the list once; not again", async () => {
    vi.stubGlobal("fetch", async () => answer("ZB-9"));
    const store = createMoveStore();
    await store.move("u1", ask(), ctx, async () => true); // left the page: kept, unseen
    const reload = vi.fn().mockResolvedValue(true);
    store.tell("u1", reload);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.get("u1")[0].seen).toBe(true);
    store.tell("u1", reload); // a re-render
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("F1: nothing unseen (none kept, another customer's, already seen) reads nothing", async () => {
    vi.stubGlobal("fetch", async () => answer("ZB-9"));
    const store = createMoveStore();
    const reload = vi.fn().mockResolvedValue(true);
    store.tell("u1", reload);
    await store.move("u1", ask(), { ...ctx, onScreen: () => true }, async () => true); // seen already: they were on the page
    store.tell("u1", reload);
    store.tell("u2", reload);
    expect(reload).not.toHaveBeenCalled();
  });
});
