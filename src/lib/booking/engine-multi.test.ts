import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("./engine-client", () => ({ getEngineClient: () => ({ rpc }) }));

import {
  fetchEngineOnlineBooking,
  fetchEnginePersonPrice,
  fetchEngineStaffByService,
  fetchEngineTieredServiceIds,
  toOnlineBooking,
} from "./engine-data";
import { rowPrice, visitTotal, type PricedService } from "./engine-price";

beforeEach(() => {
  rpc.mockReset();
});

describe("the switch (A1)", () => {
  it("is off until the studio says on with a valid max", () => {
    expect(toOnlineBooking(true, 3)).toEqual({ maxServices: 3 });
    expect(toOnlineBooking(true, 99)).toEqual({ maxServices: 10 });
    for (const [on, max] of [[false, 3], ["true", 3], [undefined, 3], [true, undefined], [true, null], [true, "3"], [true, 2.5], [true, 0]]) {
      expect(toOnlineBooking(on, max)).toEqual({ maxServices: 1 });
    }
  });

  it("the stub is off for every studio and reads nothing", async () => {
    await expect(fetchEngineOnlineBooking("any-studio")).resolves.toEqual({ maxServices: 1 });
    expect(rpc).not.toHaveBeenCalled();
  });
});

const svc = (over: Partial<PricedService> = {}): PricedService => ({ id: "s", priceNpr: 800, isCombo: false, tiered: false, ...over });

describe("a named person's price (A13)", () => {
  it("Any shows the normal price", () => {
    expect(rowPrice(svc({ tiered: true }), null)).toBe(800);
  });

  it("not tiered, even with an offer: the offer price whoever is named, and no read", async () => {
    // priceNpr is effective_price_npr (800, offer on 1000); the RPC would answer the full 1000.
    await expect(fetchEnginePersonPrice(svc(), "p")).resolves.toBe(800);
    expect(rowPrice(svc(), "p")).toBe(800);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("tiered: the person's own price, read once per service and person", async () => {
    rpc.mockResolvedValue({ data: 1600, error: null });
    const s = svc({ id: "tiered-1", tiered: true });
    await expect(fetchEnginePersonPrice(s, "p")).resolves.toBe(1600);
    await expect(fetchEnginePersonPrice(s, "p")).resolves.toBe(1600);
    expect(rpc.mock.calls).toEqual([["service_price_for_therapist", { p_service_id: "tiered-1", p_therapist_id: "p" }]]);
    expect(rowPrice(s, "p", 1600)).toBe(1600);
  });

  it("a failed read is never another price, and is asked again", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "x" } }).mockResolvedValueOnce({ data: 1200, error: null });
    const s = svc({ id: "tiered-2", tiered: true });
    await expect(fetchEnginePersonPrice(s, "p")).resolves.toBeNull();
    await expect(fetchEnginePersonPrice(s, "p")).resolves.toBe(1200);
    expect(rowPrice(s, "p", null)).toBeNull();
    expect(rowPrice(s, "p")).toBeNull();
  });

  // bookX prices a combo step by step (_combo_write_lines); service_price_for_therapist on the combo's own id
  // returns its raw row (2000 for a combo that books at 3200-3500), so it is never asked.
  it("a combo: tiered = Price at studio, otherwise the normal price, never a read", async () => {
    await expect(fetchEnginePersonPrice(svc({ isCombo: true, tiered: true }), "p")).resolves.toBeNull();
    await expect(fetchEnginePersonPrice(svc({ isCombo: true }), "p")).resolves.toBe(800);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("price types unread: a named row is unknown", () => {
    expect(rowPrice(svc({ tiered: null }), "p")).toBeNull();
    expect(rowPrice(svc({ tiered: null }), null)).toBe(800);
  });

  it("the total is the sum of the rows, From when one is unknown", () => {
    expect(visitTotal([800, 1600])).toEqual({ totalNpr: 2400, isFrom: false });
    expect(visitTotal([800, null])).toEqual({ totalNpr: 800, isFrom: true });
  });

  it("reads which services are tiered; a failed read is null", async () => {
    rpc.mockResolvedValueOnce({ data: [{ id: "a", price_type: "tiered" }, { id: "b", price_type: "flat" }], error: null });
    await expect(fetchEngineTieredServiceIds("o")).resolves.toEqual(new Set(["a"]));
    rpc.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    await expect(fetchEngineTieredServiceIds("o")).resolves.toBeNull();
  });
});

describe("staff lists per service (A8, A18)", () => {
  it("one read per service; staff choice off asks for ids with p_for_group_booking", async () => {
    rpc.mockImplementation((_fn: string, args: { p_service_ids: string[] }) =>
      Promise.resolve(args.p_service_ids[0] === "bad" ? { data: null, error: { message: "x" } } : { data: [{ id: "p", name: null }], error: null })
    );
    const lists = await fetchEngineStaffByService("o", "b", ["a", "bad"], true);
    expect(lists.a?.map((t) => [t.id, t.name])).toEqual([["p", ""]]);
    expect(lists.bad).toBeNull();
    expect(rpc.mock.calls.map((c) => [c[1].p_service_ids, c[1].p_for_group_booking])).toEqual([
      [["a"], true],
      [["bad"], true],
    ]);
  });
});
