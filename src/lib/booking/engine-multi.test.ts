import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("./engine-client", () => ({ getEngineClient: () => ({ rpc }) }));

import {
  fetchEngineCoupleServiceIds,
  fetchEngineOnlineBooking,
  fetchEngineQuote,
  fetchEnginePersonPrice,
  fetchEngineStaffByService,
  fetchEngineTieredServiceIds,
  toOnlineBooking,
  toVisitQuote,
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

  it("B9: reads the studio's own setting", async () => {
    rpc.mockResolvedValue({ data: { multi_service_bookings: true, max_online_services: 4 }, error: null });
    await expect(fetchEngineOnlineBooking("o")).resolves.toEqual({ maxServices: 4 });
    expect(rpc).toHaveBeenCalledWith("public_get_online_booking_settings", { p_org_slug: "o" });
  });

  it("B9: off, a failed read, a missing function or an odd reply all read as off", async () => {
    for (const reply of [
      { data: { multi_service_bookings: false, max_online_services: 1 }, error: null },
      { data: { multi_service_bookings: true, max_online_services: 4 }, error: { message: "boom" } },
      { data: null, error: { code: "PGRST202" } },
      { data: "yes", error: null },
      { data: null, error: null },
    ]) {
      rpc.mockResolvedValueOnce(reply);
      await expect(fetchEngineOnlineBooking("o")).resolves.toEqual({ maxServices: 1 });
    }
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

describe("ZMKT-87 couple services are booked alone", () => {
  it("lists the ids bookX marks is_couple", async () => {
    rpc.mockResolvedValue({ data: [{ id: "a", is_couple: true }, { id: "b", is_couple: false }], error: null });
    await expect(fetchEngineCoupleServiceIds("o")).resolves.toEqual(["a"]);
  });

  it("before migration 514 (no column), or on a failed read, none are couple", async () => {
    rpc.mockResolvedValueOnce({ data: [{ id: "a", is_combo: false }], error: null });
    await expect(fetchEngineCoupleServiceIds("o")).resolves.toEqual([]);
    rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    await expect(fetchEngineCoupleServiceIds("o")).resolves.toEqual([]);
  });
});

describe("ZMKT-87 the quote (B3)", () => {
  const row = (row_index: number, start_time: string, end_time: string, final_amount: number) => ({ row_index, service_name: `s${row_index}`, start_time, end_time, final_amount });
  const reply = { success: true, total: 1350, rows: [row(1, "11:45:00", "12:00:00", 150), row(0, "11:00:00", "11:45:00", 1200)] };

  it("sends the rows and reads prices, lengths and total in row order", async () => {
    rpc.mockResolvedValue({ data: reply, error: null });
    await expect(fetchEngineQuote("o", "br", "2026-12-20", "11:00", [{ serviceId: "a", therapistId: "p" }, { serviceId: "b", therapistId: null }])).resolves.toEqual({
      ok: true,
      total: 1350,
      rows: [{ name: "s0", minutes: 45, price: 1200 }, { name: "s1", minutes: 15, price: 150 }],
    });
    expect(rpc).toHaveBeenCalledWith("public_quote_visit", {
      p_org_slug: "o",
      p_branch_id: "br",
      p_date: "2026-12-20",
      p_start_time: "11:00:00",
      p_rows: [{ service_id: "a", therapist_id: "p" }, { service_id: "b", therapist_id: null }],
    });
  });

  it("a refusal keeps its code and row", () => {
    expect(toVisitQuote({ success: false, error_code: "COMBO_NOT_ALONE", row_index: 1 }, 2)).toEqual({ ok: false, errorCode: "COMBO_NOT_ALONE", rowIndex: 1 });
    expect(toVisitQuote({ success: false, error_code: "ORG_NOT_ENABLED", row_index: null }, 2)).toEqual({ ok: false, errorCode: "ORG_NOT_ENABLED", rowIndex: null });
  });

  it("anything it can't read is null, never a price", async () => {
    expect(toVisitQuote(null, 2)).toBeNull();
    expect(toVisitQuote(reply, 3)).toBeNull();
    expect(toVisitQuote({ ...reply, total: null }, 2)).toBeNull();
    expect(toVisitQuote({ ...reply, rows: [row(0, "11:00:00", "11:45:00", 1), { row_index: 1 }] }, 2)).toBeNull();
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    await expect(fetchEngineQuote("o", "br", "2026-12-20", "11:00", [{ serviceId: "a", therapistId: null }])).resolves.toBeNull();
  });
});
