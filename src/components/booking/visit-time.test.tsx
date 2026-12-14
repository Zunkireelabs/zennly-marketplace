import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SmartTip, SoloDay } from "@/lib/booking/engine-availability";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/providers/x/book/time" }));

const slot = (time24: string, isAvailable: boolean) => ({
  time24,
  time12: time24,
  maleAvailable: true,
  femaleAvailable: true,
  isPast: false,
  isAvailable,
});
const day = (date: string, free: boolean): SoloDay => ({ date, slots: [slot("11:00", false), slot("16:00", free)], isClosed: false, closedReason: null });
const person = (id: string, name: string) => ({ id, name, position: null, photoUrl: null, rating: null, experienceYears: null, bio: null });

/** The flow as the step sees it once everything has loaded. */
let who: (string | null)[] = [null, null];
let time: string | undefined;
let days = [day("2099-01-01", true), day("2099-01-02", false)];
let tips = new Map<string, SmartTip | null>();
let staffOn = true;
let checking = false;
const flow = () => {
  const rows = ["mani", "pedi"].map((id, i) => ({
    serviceId: id,
    name: id,
    minutes: 45,
    personId: who[i],
    person: who[i] ? person(who[i]!, who[i] === "rina" ? "Rina Tamang" : "Maya Shrestha") : null,
    price: 1000,
  }));
  return {
    provider: { slug: "x", name: "X" },
    engine: { selectedBranch: { id: "b1", name: "Main" }, branchesLoaded: true, servicesLoaded: true, services: [{ id: "mani" }, { id: "pedi" }] },
    params: { branch: "b1", service: "mani,pedi", staff: "any", date: "2099-01-01", time },
    branchReady: true,
    multiBranch: false,
    locked: false,
    studioPhone: null,
    go: vi.fn(),
    staff: { on: staffOn, known: true, stepShown: staffOn, headerShown: staffOn },
    visit: {
      on: true,
      max: 3,
      picks: { ids: ["mani", "pedi"], who: {}, mode: "any" },
      rows,
      totalMinutes: 90,
      total: { totalNpr: 2000, isFrom: false },
      lists: {},
      ready: true,
      failed: false,
      retry: () => {},
      times: { days, tips, checking, minISO: "2099-01-01", failed: false, refresh: () => {}, busyNote: () => null },
    },
  };
};
vi.mock("./flow", () => ({ useBookFlow: () => flow() }));

import { VisitTimeStep } from "./visit-time";

const render = () => renderToStaticMarkup(<VisitTimeStep />).split("<aside")[0]!;
const chip = (html: string) => html.match(/<button[^>]*aria-haspopup="dialog"[^>]*><span class="truncate">([^<]*)</)?.[1];

beforeEach(() => {
  who = [null, null];
  time = undefined;
  days = [day("2099-01-01", true), day("2099-01-02", false)];
  tips = new Map();
  staffOn = true;
  checking = false;
});

describe("Time step, several services (ZMKT-83)", () => {
  it("A10: the chip reads Any, one name, or Multiple professionals; none with staff choice off", () => {
    expect(chip(render())).toBe("Any professional");
    who = ["rina", "rina"];
    expect(chip(render())).toBe("Rina Tamang");
    who = ["rina", null];
    expect(chip(render())).toBe("Multiple professionals");
    staffOn = false;
    expect(chip(render())).toBeUndefined();
  });

  it("A19: total duration, a full day is marked, 44px time buttons", () => {
    const html = render();
    expect(html).toContain("1 hr 30 min total");
    expect(html).toContain("January 2, full");
    expect(html).toMatch(/<button[^>]*min-h-11[^>]*>16:00<\/button>/);
  });

  it("A19: a day with a tip is not marked full, and the tip replaces the fully-booked box", () => {
    days = [day("2099-01-01", false), day("2099-01-02", true)];
    let html = render();
    expect(html).toContain("Fully booked on this date");
    expect(html).toContain("Next available: Friday, January 2");
    expect(html).toContain("Go to Fri 2");
    who = ["rina", "rina"];
    tips = new Map([["2099-01-01", { time24: "11:00", time12: "11:00", therapistIds: ["rina", null], switched: [1] }]]);
    html = render();
    expect(html).not.toContain("January 1, full");
    expect(html).not.toContain("Fully booked on this date");
    expect(html).toContain("No time on Thu 1 with Rina for both. Want 11:00 like this?");
  });

  it("A19: nothing later either", () => {
    days = [day("2099-01-01", false)];
    expect(render()).toContain("Try another day or another professional.");
  });

  it("A20: a chosen time shows the visit with each start; mixed rows say who", () => {
    who = ["rina", null];
    time = "16:00";
    const html = render();
    expect(html).toContain("Your visit, 16:00 – ");
    expect(html).toContain("4:00");
    expect(html).toContain("4:45");
    expect(html).toContain("with Rina Tamang");
    expect(html).toContain("studio assigns");
    expect(html).not.toMatch(/disabled=""[^>]*>Continue/);
  });

  it("ZMKT-87 B14: while bookX is being asked, no time is offered and Continue waits", () => {
    time = "16:00";
    checking = true;
    const html = render();
    expect(html).toContain("Loading times…");
    expect(html).not.toMatch(/<button[^>]*>16:00<\/button>/);
    expect(renderToStaticMarkup(<VisitTimeStep />)).toMatch(/disabled=""[^>]*>Continue/);
  });
});
