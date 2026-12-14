import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/providers/x/book/time" }));
vi.mock("./flow", () => ({ useBookFlow: () => ({}) }));

import { SmartTipCard, tipCopy, type TipFacts } from "./smart-tip";

/** Three 1-hour-ish services from 11:00; who = the person chosen per row (null = Any). */
const names: Record<string, string> = { rina: "Rina Tamang", maya: "Maya Shrestha", sita: "Sita Gurung" };
const row = (serviceId: string, minutes: number, who: string | null) => ({
  serviceId,
  name: serviceId,
  minutes,
  personId: who,
  person: who ? { id: who, name: names[who], position: null, photoUrl: null, rating: null, experienceYears: null, bio: null } : null,
});
const facts = (who: (string | null)[], switched: number[], extra: Partial<TipFacts> = {}): TipFacts => {
  const minutes = [60, 30, 30];
  const rows = who.map((w, i) => row(["Gel", "Art", "Massage"][i], minutes[i], w));
  return {
    rows,
    tip: { time24: "11:00", time12: "11:00 AM", switched, therapistIds: who.map((w, i) => (switched.includes(i) ? null : w)) },
    keep: false,
    fit: "4:00 PM",
    dayName: "Thu 17",
    nextDayName: "Fri 18",
    ...extra,
  };
};
const last = (f: TipFacts) => {
  const l = tipCopy(f).last;
  return l && `${l.before}${l.bold}${l.after}`;
};

describe("Smart tip wording (A24 content)", () => {
  const rina = ["rina", "rina", "rina"];

  it("earlier, one person for everything", () => {
    const f = facts(rina, [1, 2]);
    const c = tipCopy(f);
    expect(c.headline).toBe("Want to come earlier, at 11:00 AM?");
    expect(c.reason).toBe("Rina only has time for 1 service then. So:");
    expect(c.services.map((s) => `${s.name}: ${s.who}`)).toEqual(["Gel: with Rina", "Art: the studio picks for you", "Massage: the studio picks for you"]);
    expect(c.button).toBe("Yes, choose 11:00 AM");
    expect(last(f)).toBe("Or pick 4:00 PM below to have Rina for all 3.");
  });

  it("no fit that day: names the day and offers the next one", () => {
    const f = facts(rina, [2], { fit: null });
    expect(tipCopy(f).headline).toBe("No time on Thu 17 with Rina for all 3. Want 11:00 AM like this?");
    expect(tipCopy(f).reason).toBe("Rina only has time for 2 services then. So:");
    expect(last(f)).toBe("Or try Fri 18 to have Rina for all 3.");
    expect(last({ ...f, nextDayName: null })).toBeNull();
  });

  it("keep the cleared time: who is busy and when; no last line on a day with no fit", () => {
    // Rina's second service starts an hour after 11:00.
    const f = facts(rina, [1], { keep: true });
    expect(tipCopy(f).headline).toBe("Want to keep 11:00 AM?");
    expect(tipCopy(f).reason).toMatch(/^Rina is busy at 12:00\sPM\. So:$/);
    expect(last(f)).toBe("Or pick 4:00 PM below to have Rina for all 3.");
    expect(last({ ...f, fit: null })).toBeNull();
  });

  it("two services: for both", () => {
    const f = facts(["rina", "rina"], [1]);
    expect(last(f)).toBe("Or pick 4:00 PM below to have Rina for both.");
  });

  it("one person not chosen for every service: your choices", () => {
    const f = facts(["rina", null, "rina"], [2], { fit: null });
    expect(tipCopy(f).headline).toBe("No time on Thu 17 with your choices. Want 11:00 AM like this?");
    expect(tipCopy(f).reason).toBe("Rina only has time for 1 service then. So:");
    expect(last(f)).toBe("Or try Fri 18 to keep your choices.");
  });

  it("more than one named person: one blocked, then several", () => {
    const one = facts(["rina", "maya", "rina"], [1]);
    expect(tipCopy(one).reason).toBe("Maya is busy then. So:");
    expect(last(one)).toBe("Or pick 4:00 PM below to keep your choices.");
    expect(tipCopy(facts(["rina", "maya", "sita"], [0, 1])).reason).toBe("Not everyone is free then. So:");
  });

  it("the card: label, rows, a 48px button, and the next day as a tappable line", () => {
    const html = renderToStaticMarkup(<SmartTipCard {...facts(rina, [1, 2], { fit: null })} onAccept={() => {}} onNextDay={() => {}} />);
    expect(html).toContain('aria-label="Smart tip"');
    expect(html).toContain("smart-tip");
    expect(html).toContain("Smart tip");
    expect(html).not.toContain("AI tip");
    expect(html).toMatch(/<button[^>]*h-12[^>]*>Yes, choose 11:00 AM<\/button>/);
    expect(html).toMatch(/<button[^>]*>Or try <b[^>]*>Fri 18<\/b> to have Rina for all 3\.<\/button>/);
  });
});
