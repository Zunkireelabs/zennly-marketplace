import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/providers/x/book/professional" }));

const person = (id: string, name: string) => ({ id, name, position: "Therapist", photoUrl: null, rating: null, experienceYears: null, bio: null });
const sita = person("sita", "Sita Gurung");
const maya = person("maya", "Maya Shrestha");

/** The flow as the step sees it once everything has loaded. */
let ids = ["mani", "pedi"];
let view: "each" | undefined;
const price = (serviceId: string, personId: string | null) =>
  (serviceId === "mani" ? 1200 : 1500) + (personId === "maya" && serviceId === "mani" ? 300 : 0);
const flow = () => {
  const rows = ids.map((id) => ({ serviceId: id, name: id, minutes: 45, personId: null, person: null, price: price(id, null) }));
  return {
    provider: { slug: "x", name: "X" },
    engine: { selectedBranch: { id: "b1", name: "Main" }, branchesLoaded: true, servicesLoaded: true, services: ids.map((id) => ({ id })) },
    params: { branch: "b1", service: ids.join(","), view },
    branchReady: true,
    multiBranch: false,
    locked: false,
    go: vi.fn(),
    staff: { on: true, ratings: false, known: true, stepShown: true, headerShown: true, choice: { kind: "none" } },
    visit: {
      on: true,
      max: 3,
      picks: { ids, who: {}, mode: "any" },
      rows,
      totalMinutes: 45 * ids.length,
      total: { totalNpr: 2700, isFrom: false },
      // Maya does the manicure only.
      lists: { mani: [sita, maya], pedi: [sita] },
      ready: true,
      failed: false,
      retry: () => {},
      priceOf: price,
      choose: () => "any",
    },
  };
};
vi.mock("./flow", () => ({ useBookFlow: () => flow() }));

import { VisitProfessionalStep } from "./professional-visit";

const render = () => renderToStaticMarkup(<VisitProfessionalStep />);
/** The cards only (the summary panel lists people and prices of its own). */
const cards = (html: string) => html.split('aria-label="Choose a professional"')[1]!.split("<aside")[0]!;

describe("professional step, several services (ZMKT-83, A8)", () => {
  it("Any, one for each service, and only the people who do every picked service", () => {
    ids = ["mani", "pedi"];
    view = undefined;
    const html = cards(render());
    expect(html).toContain("Any professional");
    expect(html).toContain("The studio will assign someone");
    expect(html).toContain("Choose a person for each service");
    expect(html).toContain("Sita Gurung");
    expect(html).not.toContain("Maya Shrestha"); // hidden, not greyed
    expect(html).not.toContain('aria-checked="true"'); // nothing chosen yet
  });

  it("one service: no per-service card; a price only where it differs from the normal one (A13)", () => {
    ids = ["mani"];
    view = undefined;
    const html = cards(render());
    expect(html).not.toContain("Choose a person for each service");
    expect(html).toContain("Maya Shrestha");
    expect(html).toContain("1,500");
    expect(html).not.toContain("1,200");
  });

  it("A9: the per-service screen lists every service with its current choice", () => {
    ids = ["mani", "pedi"];
    view = "each";
    const html = cards(render());
    expect(html).toContain("Choose who does each service.");
    expect(html).toContain('aria-label="mani: Any professional. Change"');
    expect(html).toContain('aria-label="pedi: Any professional. Change"');
  });
});
