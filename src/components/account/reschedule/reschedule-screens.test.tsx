import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SmartTip, SoloDay } from "@/lib/booking/engine-availability";
import { backToTimes, isNoChange, newPeopleOf, pickPerson, togglePersons, type BookedRow, type Choice } from "@/lib/account/reschedule";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/account/appointments/reschedule/ZB-1", useRouter: () => ({ push: () => {} }) }));
// The booking pieces we reuse import the booking flow's context; none of them is rendered with it here.
vi.mock("@/components/booking/flow", () => ({ useBookFlow: () => ({}) }));

import { OutcomeNotice, RescheduleDone, type Unmoved } from "./reschedule-outcome";
import { RescheduleHeader, ReschedulePanel } from "./reschedule-parts";
import { RescheduleReview, type ReviewProps } from "./reschedule-review";
import { RescheduleTime, type RescheduleTimeProps } from "./reschedule-time";

const slot = (time24: string, isAvailable: boolean) => ({ time24, time12: time24, maleAvailable: true, femaleAvailable: true, isPast: false, isAvailable });
const day = (date: string, free: boolean): SoloDay => ({ date, slots: [slot("11:00", free), slot("16:00", free)], isClosed: false, closedReason: null });
const person = (id: string, name: string) => ({ id, name, position: null, photoUrl: null, rating: null, experienceYears: null, bio: null });
const row = (over: Partial<BookedRow> = {}): BookedRow => ({ serviceId: "s1", name: "Brow Lamination", minutes: 60, personId: "t1", personName: "Anita Gurung", price: 2500, date: "2099-01-01", start: "14:00", ...over });

const timeProps = (over: Partial<RescheduleTimeProps> = {}): RescheduleTimeProps => ({
  studioName: "Sami's",
  mode: "full",
  rows: [row()],
  people: [person("t1", "Anita Gurung"), person("t2", "Pooja Tamang")],
  canChoosePerson: true,
  currentPersonId: "t1",
  personId: "t1",
  priceOf: (id) => (id === "t2" ? 3000 : 2500),
  days: [day("2099-01-01", true), day("2099-01-02", false)],
  tips: new Map(),
  tipRows: [{ serviceId: "s1", name: "Brow Lamination", minutes: 60, personId: "t1", person: person("t1", "Anita Gurung") }],
  checking: false,
  failed: false,
  minISO: "2099-01-01",
  currentISO: "2099-01-01",
  date: undefined,
  time: undefined,
  noChange: false,
  totalMinutes: 60,
  studioPhone: null,
  lost: null,
  personOpen: false,
  onTogglePerson: () => {},
  onPerson: () => {},
  onDay: () => {},
  onTime: () => {},
  onAcceptTip: () => {},
  onRetry: () => {},
  ...over,
});
const time = (over?: Partial<RescheduleTimeProps>) => renderToStaticMarkup(<RescheduleTime {...timeProps(over)} />);

describe("Time step (AC1-3)", () => {
  it("AC1: the service is locked with its length and price; the day the booking is on is marked; its times are offered", () => {
    const html = time();
    expect(html).toContain("Your service");
    expect(html).toContain("Service can’t be changed.");
    expect(html).toContain("Brow Lamination");
    expect(html).toContain("1 hr · NPR 2,500");
    expect(html).toContain("your booking now");
    expect(html).toMatch(/<button[^>]*>16:00<\/button>/);
  });

  it("AC2 full, collapsed: the service, then one row \"With <name> · Change\"; the list is closed", () => {
    const html = time();
    expect(html.indexOf("Your service")).toBeLessThan(html.indexOf("With "));
    expect(html.indexOf("With ")).toBeLessThan(html.indexOf("Choose a day"));
    expect(html.indexOf("Choose a day")).toBeLessThan(html.indexOf("Choose a time"));
    expect(html).toMatch(/With <span class="font-semibold">Anita Gurung<\/span><\/p><button[^>]*aria-expanded="false"[^>]*>Change</);
    expect(html).toContain("min-h-11");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).not.toContain("Pooja Tamang");
  });

  it("AC2 full, Change tapped: the list opens in place, Any first, the current one tagged, another's own price shown", () => {
    const html = time({ personOpen: true });
    expect(html).toContain('aria-expanded="true"');
    expect(html.indexOf("Any professional")).toBeLessThan(html.indexOf("Anita Gurung", html.indexOf("radiogroup")));
    expect(html).toContain("Current");
    expect(html).toContain("The studio will assign someone");
    expect(html).toMatch(/Pooja Tamang[\s\S]*3,000/);
    expect(html).toContain('aria-checked="true"');
    expect(html.indexOf("With ")).toBeLessThan(html.indexOf('role="radiogroup"'));
    expect(html.indexOf('role="radiogroup"')).toBeLessThan(html.indexOf("Choose a day"));
  });

  it("the row names Any when Any is picked", () => {
    expect(time({ personId: null })).toContain('<span class="font-semibold">Any professional</span>');
  });

  it("AC2 date_time_only: no Change, no list, the people named in a locked row with the one-line reason", () => {
    const html = time({ mode: "date_time_only", canChoosePerson: false, rows: [row(), row({ serviceId: "s2", name: "Threading", personId: "t2", personName: "Sunita Rai" })] });
    expect(html).not.toContain("Change");
    expect(html).not.toContain('role="radiogroup"');
    expect(html).toContain("With <span");
    expect(html).toContain("Anita Gurung, Sunita Rai");
    expect(html).toContain("Online you can only pick a new date and time for this booking. To change who does it, contact Sami&#x27;s.");
    expect(html).toContain("Your services");
    expect(html.indexOf("Your services")).toBeLessThan(html.indexOf("With "));
    expect(html.indexOf("With ")).toBeLessThan(html.indexOf("Choose a day"));
  });

  it("AC3: a Smart tip shows with booking's own words, and its button picks the tip's time", () => {
    const tip: SmartTip = { time24: "11:00", time12: "11:00", therapistIds: ["t1"], switched: [] };
    const html = time({ tips: new Map([["2099-01-01", { ...tip, therapistIds: [null], switched: [0] }]]) });
    expect(html).toContain("Smart tip");
    expect(html).toContain("Yes, choose 11:00");
  });

  it("states: loading, checking, failed with Try again, closed day, fully booked with the next day", () => {
    expect(time({ days: null })).toContain("Loading days…");
    expect(time({ checking: true })).toContain("Loading times…");
    const failed = time({ failed: true });
    expect(failed).toContain("We couldn&#x27;t load available times.");
    expect(failed).toContain("Try again");
    expect(time({ days: [{ ...day("2099-01-01", false), isClosed: true, closedReason: "day-off" }] })).toContain("closed");
    const full = time({ days: [day("2099-01-01", false), day("2099-01-02", true)] });
    expect(full).toContain("Fully booked on this date");
    expect(full).toContain("Next available");
  });

  it("a picked time is shown as the visit and a time that no longer fits says so", () => {
    expect(time({ time: "16:00" })).toContain("16:00 –");
    expect(time({ lost: { date: "2099-01-01", time: "09:00" } })).toContain("no longer fits");
  });
});

describe("ZMKT-137: a pick that is the booking as it is now", () => {
  const SAME = "That’s the time you already have. Pick a different day, time or professional.";
  const current = { date: "2099-01-01", start: "14:00" };

  it.each([
    ["same day, same time, same professional", "2099-01-01", "14:00", false, true],
    ["same time as HH:MM:SS from the slot", "2099-01-01", "14:00:00", false, true],
    ["same day and time, a different professional (or Any)", "2099-01-01", "14:00", true, false],
    ["same day, another time", "2099-01-01", "16:00", false, false],
    ["another day, same time", "2099-01-02", "14:00", false, false],
    ["nothing picked yet", "2099-01-01", undefined, false, false],
  ])("%s", (_, date, t, personChanged, expected) => {
    expect(isNoChange(current, date, t, personChanged)).toBe(expected);
  });

  it("the reason is one line under the picked time, and only when it is the same", () => {
    const html = time({ date: "2099-01-01", time: "16:00", noChange: true });
    expect(html).toContain(SAME);
    expect(html).toContain("16:00 –");
    expect(time({ date: "2099-01-01", time: "16:00", noChange: false })).not.toContain(SAME);
    expect(time({ noChange: true })).not.toContain(SAME); // nothing picked: nothing to say
  });

  it("Continue is switched off when the panel is told so, and on otherwise", () => {
    const panel = (disabled: boolean) =>
      renderToStaticMarkup(<ReschedulePanel studioName="Sami's" branchLine={null} when="Fri 1 Jan · 2:00 PM" lines={[]} summary="x" price={2500} was={null} actionLabel="Continue" onAction={() => {}} disabled={disabled} />);
    expect(panel(true)).toMatch(/<button[^>]*disabled=""[^>]*>Continue/);
    expect(panel(false)).not.toMatch(/disabled=""/);
  });

  it("the route's NO_CHANGE says nothing moved, sends the customer back to the times, and is not a 'contact the studio'", () => {
    const html = refused("NO_CHANGE");
    expect(html).toContain("That’s the time you already have");
    expect(html).toContain("has not been changed");
    expect(html).not.toContain("Contact");
    expect(backToTimes("NO_CHANGE")).toBe(true);
  });
});

const review = (over: Partial<ReviewProps> = {}) =>
  renderToStaticMarkup(
    <RescheduleReview
      {...{
        studioName: "Sami's",
        rows: [row({ date: "2099-12-18", start: "14:00" })],
        newDate: "2099-12-19",
        newTime: "11:30",
        newPeople: ["Anita Gurung"],
        oldTotal: 2500,
        newTotal: 2500,
        priceMayChange: false,
        priceRefused: null,
        insideCutoff: null,
        lastMove: false,
        cutoffHours: 12,
        ...over,
      }}
    />
  );

describe("Review (AC4)", () => {
  it("Was and Now: date, time, who, price; the price stays the same; you pay at the studio", () => {
    const html = review();
    for (const w of ["Was", "Now", "Fri 18 Dec 2099", "Sat 19 Dec 2099", "2:00 PM", "11:30 AM", "Anita Gurung", "NPR 2,500"]) expect(html).toContain(w);
    expect(html).toContain("The price stays the same.");
    expect(html).toContain("You pay at the studio. You can reschedule online up to 12 hours before.");
    expect(html).not.toContain("won&#x27;t be able");
  });

  it("ZMKT-140: WAS and NOW sit over the old and new values: the header row has the same three columns as the rows, and no header cell leaves the grid", () => {
    const rows = [...review().matchAll(/<div role="row" class="([^"]*)">(.*?)<\/div>/g)].map(([, cls, inner]) => ({
      cls,
      cells: [...inner.matchAll(/<span role="(\w+)"(?: class="([^"]*)")?>([^<]*)<\/span>/g)].map(([, role, c = "", text]) => ({ role, c, text })),
    }));
    const [head, date, time] = rows;
    expect(head.cells.map((c) => [c.role, c.text])).toEqual([["columnheader", "Detail"], ["columnheader", "Was"], ["columnheader", "Now"]]);
    // sr-only is position:absolute: an absolute child is not a grid item, so Was and Now would slide one column left.
    for (const c of head.cells) expect(c.c).not.toMatch(/(^|\s)(sr-only|absolute|hidden)(\s|$)/);
    // The same column template as the lines below, and the same number of cells in each.
    const template = (cls: string) => cls.match(/grid-cols-\[\S+/)![0];
    for (const line of [date, time]) {
      expect(template(line.cls)).toBe(template(head.cls));
      expect(line.cells).toHaveLength(head.cells.length);
    }
    expect(date.cells.map((c) => c.text)).toEqual(["Date", "Fri 18 Dec 2099", "Sat 19 Dec 2099"]); // label, then the Was column, then the Now column
  });

  describe("ZMKT-139: the With row says the same on both sides when the person is not changing", () => {
    // Review gets newPeople=[] when the person is untouched (the flow passes one only when it changed).
    const withRow = (html: string) => html.match(/<span role="rowheader"[^>]*>With<\/span><span role="cell"[^>]*>([^<]*)<\/span><span role="cell" class="([^"]*)">([^<]*)<\/span>/)!;
    const highlighted = (cls: string) => cls.includes("bg-primary/10");

    it("the flow passes a person on only when it changed (one service, full mode)", () => {
      expect(newPeopleOf(true, "full", false, null)).toEqual([]); // Any booking, picker shown, untouched
      expect(newPeopleOf(true, "full", false, "Anita Gurung")).toEqual([]); // named, untouched
      expect(newPeopleOf(true, "full", true, null)).toEqual([null]); // named → Any
      expect(newPeopleOf(true, "full", true, "Pooja Tamang")).toEqual(["Pooja Tamang"]);
      expect(newPeopleOf(false, "full", true, "Pooja Tamang")).toEqual([]); // several services: never
      expect(newPeopleOf(true, "date_time_only", true, "Pooja Tamang")).toEqual([]); // date and time only: never
    });

    it("nobody named, untouched: 'Studio assigns' on both sides, no highlight", () => {
      const [, was, cls, now] = withRow(review({ rows: [row({ personId: null, personName: null })], newPeople: [] }));
      expect([was, now, highlighted(cls)]).toEqual(["Studio assigns", "Studio assigns", false]);
    });

    it("named, untouched: the name on both sides, no highlight", () => {
      const [, was, cls, now] = withRow(review({ newPeople: [] }));
      expect([was, now, highlighted(cls)]).toEqual(["Anita Gurung", "Anita Gurung", false]);
    });

    it("named → Any: 'Any professional' is the change, highlighted", () => {
      const [, was, cls, now] = withRow(review({ newPeople: [null] }));
      expect([was, now, highlighted(cls)]).toEqual(["Anita Gurung", "Any professional", true]);
    });

    it("named → someone else: the new name is the change, highlighted", () => {
      const [, was, cls, now] = withRow(review({ newPeople: ["Pooja Tamang"] }));
      expect([was, now, highlighted(cls)]).toEqual(["Anita Gurung", "Pooja Tamang", true]);
    });

    it("nobody named → a named person: highlighted", () => {
      const [, was, cls, now] = withRow(review({ rows: [row({ personId: null, personName: null })], newPeople: ["Pooja Tamang"] }));
      expect([was, now, highlighted(cls)]).toEqual(["Studio assigns", "Pooja Tamang", true]);
    });
  });

  it("a new professional with a higher price says so in the table and in words", () => {
    const html = review({ newPeople: ["Pooja Tamang"], newTotal: 3000 });
    expect(html).toContain("The price goes up by NPR 500.");
    expect(html).toContain("Pooja Tamang charges NPR 3,000 for Brow Lamination. You pay NPR 3,000 at the studio.");
    expect(html).toContain("NPR 3,000");
  });

  it("a lower price is calm, not a warning", () => {
    const html = review({ newPeople: ["Sunita Rai"], newTotal: 2000 });
    expect(html).toContain("The price goes down by NPR 500.");
    expect(html).toContain("border-primary/30");
  });

  it("Any on a staff-priced service: the price may change", () => {
    const html = review({ newPeople: [null], priceMayChange: true });
    expect(html).toContain("Any professional");
    expect(html).toContain("Final price may change depending on who the studio assigns.");
  });

  it("inside the reschedule cut-off: the can't-reschedule-again warning; the last move: its own warning", () => {
    const html = review({ insideCutoff: { hours: 12 }, lastMove: true });
    expect(html).toContain("You won&rsquo;t be able to reschedule this online again after confirming.".replace("&rsquo;", "’"));
    expect(html).toContain("The new time is less than 12 hours away. To reschedule again, contact Sami&#x27;s.");
    expect(html).toContain("This is the last time you can reschedule this booking online.");
  });

  it("two services: the professional of each, as it was and as it will be (date and time only: unchanged)", () => {
    const html = review({ rows: [row(), row({ serviceId: "s2", name: "Threading", personId: "t2", personName: "Sunita Rai" })], newPeople: [], oldTotal: 4300, newTotal: 4300 });
    expect(html).toContain("Brow Lamination");
    expect(html).toContain("Threading");
    expect(html).toContain("Sunita Rai");
    expect(html.match(/Sunita Rai/g)).toHaveLength(2);
  });

  it("after PRICE_CHANGED the table shows the new price and no second 'goes up' box", () => {
    const html = review({ newPeople: ["Pooja Tamang"], newTotal: 3200, priceRefused: { oldPrice: 3000 } });
    expect(html).toContain("NPR 3,200");
    expect(html).not.toContain("The price goes up");
  });
});

const notice = (outcome: Unmoved) =>
  renderToStaticMarkup(<OutcomeNotice outcome={outcome} token={1} studioName="Sami's" phone="9800000000" cutoffHours={12} onLogIn={() => {}} onBackToTimes={() => {}} />);
const refused = (code: string, more: object = {}) => notice({ kind: "refused", refusal: { ok: false, code, ...more } as never });

describe("Refusals (AC6, AC8)", () => {
  it("every notice is an alert that can take focus", () => {
    for (const html of [refused("TIME_GONE"), refused("PAID"), notice({ kind: "again", code: "RETRY" }), notice({ kind: "unconfirmed" }), notice({ kind: "signed-out" })]) {
      expect(html).toContain('role="alert"');
      expect(html).toContain('tabindex="-1"');
    }
  });

  it("TIME_GONE: another time; nothing moved", () => {
    const html = refused("TIME_GONE");
    expect(html).toContain("That time was just taken");
    expect(html).toContain("Pick another time. Your booking has not been changed.");
  });

  it("TOO_FAR_AHEAD: says the day is too far ahead, and that nothing moved (bookX ZNLY-793)", () => {
    const html = refused("TOO_FAR_AHEAD");
    expect(html).toContain("That day is too far ahead to book online. Pick an earlier day.");
    expect(html).not.toContain("can’t be rescheduled online");
  });

  it("PRICE_CHANGED: the new price, and that nothing has changed yet", () => {
    const html = refused("PRICE_CHANGED", { newPrice: 3200, oldPrice: 3000 });
    expect(html).toContain("The price changed. Check the new price.");
    expect(html).toContain("The price is now NPR 3,200, not NPR 3,000. Your booking has not been rescheduled yet.");
  });

  it("BOOKING_CHANGED: where it is now, and the way back", () => {
    const html = refused("BOOKING_CHANGED", { currentStarts: ["2099-12-20T09:00"] });
    expect(html).toContain("The studio changed this booking");
    expect(html).toContain("It is now on Sun 20 Dec 2099 at 9:00 AM");
    expect(html).toContain('href="/account/appointments"');
  });

  it("TOO_LATE, PAID, MOVE_LIMIT, RESCHEDULE_OFF, LOCKED...: say why, and contact the studio with a Call link", () => {
    for (const [code, line] of [["TOO_LATE", "closes 12 hours before"], ["PAID", "payment on it"], ["MOVE_LIMIT", "as many times as you can"], ["RESCHEDULE_OFF", "doesn’t offer rescheduling"], ["LOCKED", "closed its books"]] as const) {
      const html = refused(code);
      expect(html).toContain(line);
      expect(html).toContain("Contact Sami&#x27;s if you need help.");
      expect(html).toContain("tel:");
    }
  });

  it("RETRY / UNAVAILABLE / RATE_LIMITED: try again, nothing changed; no answer: it won't move twice", () => {
    expect(notice({ kind: "again", code: "RETRY" })).toContain("Nothing was changed. Try again.");
    expect(notice({ kind: "again", code: "UNAVAILABLE" })).toContain("Try again in a moment.");
    expect(notice({ kind: "again", code: "RATE_LIMITED" })).toContain("Wait a minute");
    expect(notice({ kind: "unconfirmed" })).toContain("won’t move your booking twice");
  });

  it("signed out: log in", () => {
    expect(notice({ kind: "signed-out" })).toContain("Log in");
  });

  it("nothing here ever says it was rescheduled", () => {
    for (const html of [refused("TIME_GONE"), refused("PRICE_CHANGED", { newPrice: 1 }), notice({ kind: "unconfirmed" })]) expect(html).not.toMatch(/is rescheduled|was rescheduled\b/);
  });
});

describe("Done (AC7)", () => {
  const moved = {
    bookingNumber: "ZB-20490",
    previousBookingNumber: "ZB-20481",
    start: "2099-12-19T11:30:00+05:45",
    end: "2099-12-19T12:30:00+05:45",
    professional: { id: "t2", name: "Pooja Tamang" },
    services: [{ name: "Brow Lamination", start: "2099-12-19T11:30:00+05:45", professional: "Pooja Tamang" }],
    price: { old: 2500, new: 3000, changed: true },
    movesLeft: 1,
    replayed: false,
  };
  const html = renderToStaticMarkup(<RescheduleDone moved={moved} studioName="Sami's" studioImage={null} rows={[row({ date: "2099-12-18", start: "14:00" })]} ready onDone={() => {}} />);

  it("the new date, time and number, the old number, and what it was", () => {
    for (const w of ["Your booking is rescheduled", "ZB-20490", "was <span", "ZB-20481", "Sat 19 Dec 2099 at 11:30 AM", "NPR 3,000", "Brow Lamination with Pooja Tamang", "Was: Fri 18 Dec 2099 at 2:00 PM with Anita Gurung.", "The price was NPR 2,500.", "Back to appointments"])
      expect(html).toContain(w);
  });

  it("the heading takes focus and is announced", () => {
    expect(html).toMatch(/<h1[^>]*tabindex="-1"[^>]*role="status"|<h1[^>]*role="status"[^>]*tabindex="-1"/);
  });

  // bookX ZNLY-793: an "Any professional" move comes back with no name, or no professional at all.
  it.each([
    ["a null name", { id: null, name: null }],
    ["no professional object", undefined],
  ])("renders with %s, and leaves out 'with …'", (_label, professional) => {
    const out = renderToStaticMarkup(<RescheduleDone moved={{ ...moved, professional } as never} studioName="Sami's" studioImage={null} rows={[row({ date: "2099-12-18", start: "14:00" })]} ready onDone={() => {}} />);
    expect(out).toContain("Your booking is rescheduled");
    expect(out).toContain("Brow Lamination");
    expect(out).not.toContain("Brow Lamination with");
    expect(out).not.toContain("with null");
  });
});

describe("Change row state (AC2)", () => {
  const c: Choice = { date: "2099-01-02", time: "16:00", personId: "t1", personOpen: false };

  it("Change opens the list, tapping it again closes it", () => {
    expect(togglePersons(c).personOpen).toBe(true);
    expect(togglePersons(togglePersons(c)).personOpen).toBe(false);
  });

  it("a pick sets the person, collapses the list, and leaves the day and time for the times to be re-read against", () => {
    const open = togglePersons(c);
    expect(pickPerson(open, "t2")).toEqual({ date: "2099-01-02", time: "16:00", personId: "t2", personOpen: false });
    expect(pickPerson(open, null)).toMatchObject({ personId: null, personOpen: false });
  });
});

describe("CodeRabbit on PR #73 (ZMKT-125)", () => {
  it("F2: an unread price says so: not the old total as the new one, no 'stays the same', no up/down box", () => {
    const html = review({ newPeople: ["Pooja Tamang"], newTotal: null });
    expect(html).toContain("We couldn’t read this professional’s price.");
    expect(html).not.toContain("The price stays the same.");
    expect(html).not.toContain("The price goes");
    expect(html.match(/NPR 2,500/g)).toHaveLength(1); // only the Was column
  });

  it("F3: while a move is sending, Back is switched off", () => {
    const back = (backDisabled: boolean) => renderToStaticMarkup(<RescheduleHeader step="review" bookingNumber="ZB-1" studioName="Sami's" onBack={() => {}} backDisabled={backDisabled} />);
    expect(back(true)).toMatch(/<button[^>]*aria-label="Back"[^>]*disabled=""|<button[^>]*disabled=""[^>]*aria-label="Back"/);
    expect(back(false)).not.toContain('disabled=""');
  });

  it("F4: a second ask while the first is out says the first is still being sent, and that nothing new was sent", () => {
    const html = notice({ kind: "pending" });
    expect(html).toContain("still being sent");
    expect(html).toContain('role="alert"');
  });

  it("F5: Done's way back waits until the appointments list has caught up", () => {
    const moved = { bookingNumber: "ZB-2", previousBookingNumber: "ZB-1", start: "2099-12-19T11:30:00+05:45", end: "2099-12-19T12:30:00+05:45", professional: { id: "t1", name: "A" }, services: [], price: { old: 1, new: 1, changed: false }, movesLeft: 1, replayed: false };
    const done = (ready: boolean) => renderToStaticMarkup(<RescheduleDone moved={moved} studioName="Sami's" studioImage={null} rows={[row()]} ready={ready} onDone={() => {}} />);
    expect(done(false)).toMatch(/<button[^>]*disabled=""[^>]*>Updating your appointments…/);
    expect(done(true)).not.toContain('disabled=""');
    expect(done(true)).toContain("Back to appointments");
  });

  it("R3: when the list could not be re-read, Done stays usable and says the new time may take a moment", () => {
    const moved = { bookingNumber: "ZB-2", previousBookingNumber: "ZB-1", start: "2099-12-19T11:30:00+05:45", end: "2099-12-19T12:30:00+05:45", professional: { id: "t1", name: "A" }, services: [], price: { old: 1, new: 1, changed: false }, movesLeft: 1, replayed: false };
    const done = (ready: boolean, syncFailed: boolean, onRetry?: () => void) =>
      renderToStaticMarkup(<RescheduleDone moved={moved} studioName="Sami's" studioImage={null} rows={[row()]} ready={ready} syncFailed={syncFailed} onRetry={onRetry} onDone={() => {}} />);
    const line = "Your appointments may take a moment to show the new time.";
    const failed = done(true, true, () => {});
    expect(failed).toContain(line);
    expect(failed).toContain("Try again");
    expect(failed).toContain("Back to appointments");
    expect(failed).not.toContain('disabled=""');
    expect(done(true, true)).not.toContain("Try again");
    expect(done(true, false)).not.toContain(line);
    expect(done(false, true)).not.toContain(line);
  });
});
