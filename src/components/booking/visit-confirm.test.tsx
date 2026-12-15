import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readBookedSummary } from "@/lib/booking/booked-summary";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/providers/x/book/confirm" }));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: { name: "Asha", email: "a@x.com" }, ready: true, openLogin: vi.fn() }) }));
vi.mock("./ui", () => ({
  StepHeader: () => null,
  Notice: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
  SummaryPanel: ({ actionLabel, disabled, note }: { actionLabel: string; disabled?: boolean; note?: string }) => (
    <button data-note={note} disabled={disabled}>{actionLabel}</button>
  ),
  primaryButtonClass: "",
}));

let recovery: { loading: boolean; times: { date: string; time24: string; time12: string }[] } | null = null;
let quote: unknown;
let priceNote = false;
const rows = [
  { serviceId: "m", name: "Manicure", minutes: 45, personId: "p", person: { name: "Sita Gurung" }, price: 1200 },
  { serviceId: "t", name: "Threading", minutes: 15, personId: null, person: null, price: 150 },
];
vi.mock("./flow", () => ({
  useStoredBooked: () => null,
  useBookFlow: () => ({
    provider: { slug: "x", name: "X" },
    engine: { selectedBranch: { id: "b1", name: "Main" }, branchesLoaded: true },
    params: { branch: "b1", service: "m,t", staff: "p,any", date: "2099-01-01", time: "11:00" },
    service: null,
    days: null,
    staff: { stepShown: true },
    recovery,
    visit: {
      multi: true,
      rows,
      totalMinutes: 60,
      total: { totalNpr: 1350, isFrom: false },
      max: 3,
      priceNote,
      quote,
      requote: () => {},
      times: { days: [{ date: "2099-01-01", isClosed: false, closedReason: null, slots: [{ time24: "11:00", time12: "11:00 am", isAvailable: true }] }] },
    },
  }),
}));

import { ConfirmStep } from "./confirm-step";
import { VisitBooked } from "./done-step";
import { VisitPanel } from "./visit-summary";
import { priceMayChange } from "@/lib/booking/engine-price";

const render = () => renderToStaticMarkup(<ConfirmStep />);
const main = (html: string) => html.match(/<button( data-note="[^"]*")?( disabled="")?>([^<]*)<\/button>$/m)?.[0] ?? html.slice(html.lastIndexOf("<button"));

beforeEach(() => {
  recovery = null;
  priceNote = false;
  quote = { ok: true, total: 1350, rows: [] };
});

describe("Confirm, several services (ZMKT-87)", () => {
  it("B4: each service with its start, length, person and price", () => {
    const html = render();
    for (const part of ["11:00 AM", "11:45 AM", "Manicure", "45 min", "with Sita Gurung", "The studio will assign someone", "1,200", "150"]) {
      expect(html).toContain(part);
    }
    expect(html).toContain("<button>Confirm booking</button>");
  });

  it("B3: no confirming before bookX's price is in", () => {
    for (const q of [undefined, null, { ok: false, errorCode: "MULTI_SERVICE_OFF", rowIndex: null }]) {
      quote = q;
      expect(main(render())).toContain('disabled=""');
    }
  });

  it("B6: a refused visit says nothing was booked, offers times and disables 'Pick a time'", () => {
    recovery = { loading: false, times: [{ date: "2099-01-01", time24: "13:00", time12: "1:00 pm" }] };
    const html = render();
    for (const part of ["Nothing was booked.", "None of your 2 services is booked.", "Here are the nearest times that fit all 2.", "1:00 pm", "Pick another time"]) {
      expect(html).toContain(part);
    }
    expect(html).toContain('<button data-note="Nothing was booked" disabled="">Pick a time</button>');
  });
});

describe("Done, a visit (ZMKT-87, B7)", () => {
  it("shows each line from the reply and the total", () => {
    const booked = readBookedSummary({
      total: 1350,
      rows: [
        { row_index: 0, booking_number: "BK-1", service_name_snapshot: "Manicure", therapist_id: "p", date: "2099-01-01", start_time: "11:00:00", end_time: "11:45:00", final_amount: 1200 },
        { row_index: 1, booking_number: "BK-2", service_name_snapshot: "Threading", therapist_id: null, date: "2099-01-01", start_time: "11:45:00", end_time: "12:00:00", final_amount: 150 },
      ],
    });
    booked.lines![0].who = "Sita Gurung";
    const html = renderToStaticMarkup(<VisitBooked booked={booked} provider="Lotus" branch="Main" />);
    for (const part of ["Lotus", "Main", "11:00 AM – 12:00 PM", "11:45 AM · Threading", "with Sita Gurung", "The studio will assign someone", "Total · 1 hr", "1,350"]) {
      expect(html).toContain(part);
    }
  });
});

describe("the price-may-change note (ZMKT-87)", () => {
  const NOTE = "Final price may change depending on who the studio assigns.";
  const any = [{ serviceId: "m", personId: null }];

  it("AC5/AC6: only for an Any row on a service known to be priced by staff level", () => {
    expect(priceMayChange(any, new Set(["m"]))).toBe(true);
    expect(priceMayChange([{ serviceId: "m", personId: "p" }, { serviceId: "t", personId: null }], new Set(["m"]))).toBe(false);
    expect(priceMayChange(any, new Set())).toBe(false);
    expect(priceMayChange(any, null)).toBe(false);
    expect(priceMayChange(any, undefined)).toBe(false);
  });

  it("Confirm: once in the side panel, once in the body for phones, never in the phone bar", () => {
    const panel = () => renderToStaticMarkup(<VisitPanel when={null} button={<button />} />);
    expect(panel()).not.toContain(NOTE);
    expect(render()).not.toContain(NOTE);
    priceNote = true;
    const [aside, bar] = panel().split("data-bottom-bar");
    expect(aside.split(NOTE)).toHaveLength(2);
    expect(bar).not.toContain(NOTE);
    expect(render().split(NOTE)).toHaveLength(2);
    expect(render()).toMatch(/lg:hidden"><p[^>]*>Final price/);
  });

  it("Done: under the total when the booking carried it, else absent", () => {
    const booked = readBookedSummary({ total: 1350, rows: [{ row_index: 0, service_name_snapshot: "Manicure", final_amount: 1350 }] });
    const done = () => renderToStaticMarkup(<VisitBooked booked={booked} provider="Lotus" branch={null} />);
    expect(done()).not.toContain(NOTE);
    booked.priceMayChange = true;
    expect(done().split(NOTE)).toHaveLength(2);
  });
});
