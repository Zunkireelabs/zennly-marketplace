import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({})); // safeNext lives in a server module
import { bookUrl, parseBookParams } from "./booking-route";
import { safeNext } from "@/lib/supabase/api";
import {
  addPick,
  chooseEach,
  chooseFor,
  chooseForAll,
  comboBlocks,
  doesAll,
  dropIneligible,
  EACH,
  hasProfessionalStep,
  limitPicks,
  pickRows,
  picksFromParams,
  picksToParams,
  removePick,
  type PickState,
} from "./booking-picks";

const SITA = "11111111-1111-4111-8111-111111111111";
const MAYA = "22222222-2222-4222-8222-222222222222";
const empty: PickState = { ids: [], who: {}, mode: "any" };
const people = (s: PickState) => pickRows(s).map((r) => r.personId);

describe("picks keep earlier choices (A11)", () => {
  const withSita = chooseForAll(addPick(empty, "mani"), SITA);

  it("one person chosen also takes a new service they do", () => {
    const s = addPick(withSita, "lip", [SITA, MAYA]);
    expect(people(s)).toEqual([SITA, SITA]);
    expect(s.mode).toBe(SITA);
  });

  it("a service they don't do is Any, and the choice becomes per service", () => {
    const s = addPick(withSita, "gel", [MAYA]);
    expect(people(s)).toEqual([SITA, null]);
    expect(s.mode).toBe(EACH);
  });

  it("per service: a removed then re-added service gets its earlier person back", () => {
    let s = chooseEach(addPick(addPick(empty, "mani"), "lip"));
    s = chooseFor(chooseFor(s, "mani", SITA), "lip", MAYA);
    s = removePick(s, "lip");
    expect(people(s)).toEqual([SITA]);
    s = addPick(s, "lip", [SITA, MAYA]);
    expect(people(s)).toEqual([SITA, MAYA]);
  });

  it("Any chosen for all stays Any for a new or re-added service", () => {
    let s = chooseForAll(addPick(addPick(empty, "mani"), "lip"), null);
    s = addPick(removePick(s, "lip"), "lip");
    expect(people(s)).toEqual([null, null]);
    expect(s.mode).toBe("any");
  });

  it("changing one row from a one-person choice makes it per service", () => {
    const s = chooseFor(addPick(withSita, "lip"), "lip", MAYA);
    expect(s.mode).toBe(EACH);
    expect(people(s)).toEqual([SITA, MAYA]);
  });

  it("a list that arrives without the person turns that row to Any; unknown lists change nothing", () => {
    const s = addPick(withSita, "gel"); // the list wasn't in yet
    expect(dropIneligible(s, () => null)).toBe(s);
    const after = dropIneligible(s, (id) => (id === "gel" ? [MAYA] : [SITA]));
    expect(people(after)).toEqual([SITA, null]);
    expect(after.mode).toBe(EACH);
  });
});

describe("Any carries no id (A12)", () => {
  it("is null in the rows and the word any in the URL", () => {
    const s = chooseFor(chooseForAll(addPick(addPick(empty, "mani"), "lip"), null), "lip", MAYA);
    expect(people(s)).toEqual([null, MAYA]);
    expect(picksToParams(s)).toEqual({ service: "mani,lip", staff: `any,${MAYA}` });
  });
});

describe("URL and state agree (A21)", () => {
  it("round-trips one and several services", () => {
    for (const params of [
      { service: "mani", staff: SITA },
      { service: "mani", staff: "any" },
      { service: "mani,lip", staff: SITA },
      { service: "mani,lip", staff: `${SITA},any` },
    ]) {
      const url = bookUrl("x", "time", params);
      expect(picksToParams(picksFromParams(parseBookParams(new URLSearchParams(url.split("?")[1]))))).toEqual(params);
    }
  });

  it("dropping a service the branch doesn't offer keeps each person with their service", () => {
    const s = picksFromParams({ service: "mani,gone,lip", staff: `${SITA},any,${MAYA}` });
    expect(picksToParams(removePick(s, "gone"))).toEqual({ service: "mani,lip", staff: `${SITA},${MAYA}` });
  });
});

describe("who can be offered (A7, A8, A18)", () => {
  it("does all = in every list", () => {
    expect(doesAll([[SITA, MAYA], [MAYA]])).toEqual([MAYA]);
    expect(doesAll([])).toEqual([]);
  });

  it("the Professional step needs staff choice on and something to choose", () => {
    expect(hasProfessionalStep(true, 2)).toBe(true);
    expect(hasProfessionalStep(true, 1, [SITA, MAYA])).toBe(true);
    expect(hasProfessionalStep(true, 1, [SITA])).toBe(false);
    expect(hasProfessionalStep(false, 3)).toBe(false);
  });
});

describe("a combo is booked on its own (A25)", () => {
  const isCombo = (id: string) => id.startsWith("combo");

  it("blocks the other cards both ways", () => {
    expect(comboBlocks(["combo1"], "mani", isCombo)).toBe(true);
    expect(comboBlocks(["mani"], "combo1", isCombo)).toBe(true);
    expect(comboBlocks(["mani"], "lip", isCombo)).toBe(false);
    expect(comboBlocks([], "combo1", isCombo)).toBe(false);
    expect(comboBlocks(["combo1"], "combo1", isCombo)).toBe(false);
  });

  it("the URL keeps the first-picked item, with its person", () => {
    const parse = (q: string) => parseBookParams(new URLSearchParams(q), isCombo);
    expect(parse(`service=combo1,mani,lip&staff=${SITA},any,${MAYA}`)).toMatchObject({ service: "combo1", staff: SITA });
    expect(parse(`service=mani,combo1,lip&staff=${SITA},any,${MAYA}`)).toMatchObject({ service: "mani,lip", staff: `${SITA},${MAYA}` });
    expect(parse("service=combo1").service).toBe("combo1");
  });
});

describe("no more picks than the studio takes (A1, A21)", () => {
  const two = { branch: "b", service: "mani,lip", staff: `${SITA},${MAYA}` };

  it("several services off: a hand-typed list reads as its first service", () => {
    expect(limitPicks(two, 1)).toEqual({ branch: "b", service: "mani", staff: SITA });
    expect(limitPicks({ service: "mani,lip", staff: "any" }, 1)).toEqual({ service: "mani", staff: "any" });
  });

  it("within the max, or max not read yet: the same object", () => {
    expect(limitPicks(two, 3)).toBe(two);
    expect(limitPicks(two, null)).toBe(two);
  });
});

describe("the per-service screen is in the URL", () => {
  it("round-trips view=each and drops any other value", () => {
    const url = bookUrl("s", "professional", { branch: "b", service: "mani,lip", view: "each" });
    expect(parseBookParams(new URL(url, "http://x").searchParams).view).toBe("each");
    expect(parseBookParams(new URLSearchParams("view=all")).view).toBeUndefined();
  });
});

describe("ZMKT-87 sign-in in the middle of booking (B8)", () => {
  it("the page it returns to still has every service, each one's person, the day and the time", () => {
    const a = "11111111-1111-4111-8111-111111111111";
    const params = { branch: "br", service: "s1,s2", staff: `${a},any`, date: "2026-12-20", time: "11:00" };
    const next = safeNext(bookUrl("studio", "confirm", params));
    const back = parseBookParams(new URL(next, "http://x").searchParams);
    expect(back).toMatchObject(params);
    expect(picksFromParams(back).who).toEqual({ s1: a, s2: null });
  });
});
