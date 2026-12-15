import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
  usePathname: () => "/providers/x/book/services",
}));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: null, openLogin: vi.fn() }) }));

/** A studio with three plain services and one combo; `max` is what its settings allow. */
let max: number | null = 3;
const branch = { id: "b1", name: "Main", address: "Jhamsikhel", advanceBookingDays: 30 };
const service = (id: string, name: string, minutes: number, price: number, isCombo = false) => ({
  id,
  name,
  durationMinutes: minutes,
  priceNpr: price,
  description: null,
  category: "M",
  isCombo,
});
const services = [
  service("mani", "Manicure", 45, 1200),
  service("pedi", "Pedicure", 60, 1500),
  service("art", "Nail Art", 30, 500),
  service("duo", "Mani Pedi Combo", 90, 2500, true),
];
vi.mock("@/lib/booking/use-engine-booking", () => ({
  useEngineBooking: () => ({
    active: true,
    maxServices: max,
    enableRooms: true,
    orgLoaded: true,
    showStaffSelection: true,
    enableStaffRatings: false,
    therapists: [],
    therapistsKey: null,
    therapistsFailedKey: null,
    therapistWindow: null,
    availabilityVersion: 0,
    refreshAvailability: () => {},
    loadTherapists: async () => {},
    branches: [branch],
    branchesLoaded: true,
    selectedBranch: branch,
    pickBranch: () => {},
    services,
    servicesLoaded: true,
    advanceBookingDays: 30,
    genderCounts: { male: 0, female: 0 },
    genderCountsKey: null,
    loadGenderCounts: async () => {},
  }),
}));

import { BookFlow } from "./flow";
import { ServicesStep } from "./services-step";
import type { Provider } from "@/lib/providers";

const provider = {
  slug: "x",
  name: "X Studio",
  engineProviderId: "x-org",
  services: services.map((s) => ({ id: s.id, name: s.name, category: "M", durations: [s.durationMinutes], price: s.priceNpr, description: "" })),
  serviceCategories: ["M"],
} as unknown as Provider;

const render = (q: string) => {
  query = `branch=b1${q}`;
  return renderToStaticMarkup(
    <BookFlow provider={provider}>
      <ServicesStep />
    </BookFlow>
  );
};
/** One service's card button. */
const card = (html: string, id: string) => html.split(`data-service-id="${id}"`)[1]!.match(/<button[^>]*>/)![0];
const toggle = (html: string) => html.match(/<button[^>]*data-summary-toggle[^>]*>/)?.[0];
const mainButton = (html: string) => html.match(/<button[^>]*>Continue<\/button>/)![0];

beforeEach(() => {
  max = 3;
});

describe("services step, several services on (ZMKT-83)", () => {
  it("A3: nothing picked: + cards, Continue disabled, no summary control", () => {
    const html = render("");
    for (const s of services) expect(card(html, s.id)).toContain('aria-pressed="false"');
    expect(mainButton(html)).toContain('disabled=""');
    expect(toggle(html)).toBeUndefined();
    expect(html).toContain("No service selected");
  });

  it("A3, A5, A6: picked cards are ticked, the summary keeps pick order and adds up", () => {
    const html = render("&service=pedi,mani");
    expect(card(html, "pedi")).toContain('aria-pressed="true"');
    expect(card(html, "mani")).toContain('aria-pressed="true"');
    expect(card(html, "art")).not.toContain('disabled=""');
    expect(mainButton(html)).not.toContain('disabled=""');
    const panel = html.split('aria-label="Your booking"')[1]!;
    expect(panel.indexOf("Pedicure")).toBeLessThan(panel.indexOf("Manicure"));
    expect(panel).toContain("Total · 1 hr 45 min");
    expect(panel).toContain("2,700");
    expect(panel).not.toContain("studio assigns"); // people only after the Services step
  });

  it("A5: the phone bar's summary control, closed", () => {
    const html = render("&service=pedi,mani");
    expect(toggle(html)).toContain('aria-expanded="false"');
    expect(toggle(html)).toContain('aria-haspopup="dialog"');
    expect(toggle(html)).toContain("min-h-11");
    expect(html).toContain("2 services · 1 hr 45 min");
    expect(html).not.toContain('role="dialog"');
  });

  it("A4: at the max the unpicked cards are disabled and both notes show", () => {
    max = 2;
    const html = render("&service=mani,pedi");
    expect(card(html, "art")).toContain('disabled=""');
    expect(card(html, "mani")).not.toContain('disabled=""');
    expect(html).toContain("Up to 2 services per booking. Remove one to pick another.");
    expect(html).toContain("Up to 2 services per booking</p>");
  });

  it("A25: with a combo picked the others are disabled", () => {
    const html = render("&service=duo");
    expect(card(html, "duo")).toContain('aria-pressed="true"');
    for (const id of ["mani", "pedi", "art"]) expect(card(html, id)).toContain('disabled=""');
    expect(html).toContain("A combo is booked on its own. Remove it to pick other services.");
  });

  it("A25: with a service picked the combo is disabled, and says why", () => {
    const html = render("&service=mani");
    expect(card(html, "duo")).toContain('disabled=""');
    expect(card(html, "art")).not.toContain('disabled=""');
    expect(html).toContain("A combo is booked on its own.</span>");
  });

  it("A25: a URL with a combo among other services drops the combo", () => {
    const html = render("&service=mani,duo");
    expect(card(html, "duo")).toContain('aria-pressed="false"');
    expect(card(html, "mani")).toContain('aria-pressed="true"');
  });

  it("A21: a URL with more than the max keeps the first ones", () => {
    max = 2;
    const html = render("&service=art,mani,pedi");
    expect(card(html, "art")).toContain('aria-pressed="true"');
    expect(card(html, "mani")).toContain('aria-pressed="true"');
    expect(card(html, "pedi")).toContain('aria-pressed="false"');
  });

  it("max not read yet: a several-service URL waits, nothing is dropped", () => {
    max = null;
    expect(render("&service=mani,pedi")).toContain("Loading services");
  });

  it("A2: several services off: today's radio cards, a list in the URL reads as its first", () => {
    max = 1;
    const html = render("&service=mani,pedi");
    expect(card(html, "mani")).toContain('aria-checked="true"');
    expect(card(html, "pedi")).toContain('aria-checked="false"');
    expect(html).toContain("Pick one service. To book more, book them one after another.");
    expect(toggle(html)).toBeUndefined();
  });
});
