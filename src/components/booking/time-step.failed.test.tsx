import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams("branch=b1&service=s1&staff=any"),
  usePathname: () => "/providers/x/book/time",
}));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: null, openLogin: vi.fn() }) }));

/** A loaded studio whose availability read failed (or not, per test). */
let failed = true;
const branch = { id: "b1", name: "Main", advanceBookingDays: 30 };
vi.mock("@/lib/booking/use-engine-booking", () => ({
  useEngineBooking: () => ({
    active: true,
    enableRooms: true,
    orgLoaded: true,
    showStaffSelection: false,
    enableStaffRatings: false,
    staffLabel: "Professional",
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
    needsLocationStep: false,
    services: [{ id: "s1", name: "Massage", durationMinutes: 60, priceNpr: 1000, description: null, category: "M", isCombo: false }],
    servicesLoaded: true,
    rooms: [],
    bookings: [],
    closedRanges: null,
    hours: null,
    availabilityLoaded: false,
    availabilityFailed: failed,
    advanceBookingDays: 30,
    genderCounts: { male: 0, female: 0 },
    genderCountsKey: null,
    loadGenderCounts: async () => {},
    branchStatus: {},
  }),
}));

import { BookFlow } from "./flow";
import { TimeStep } from "./time-step";
import type { Provider } from "@/lib/providers";

const provider = {
  slug: "x",
  name: "X",
  engineProviderId: "x-org",
  services: [{ id: "s1", name: "Massage", category: "M", durations: [60], price: 1000, description: "" }],
  serviceCategories: ["M"],
} as unknown as Provider;

const render = () =>
  renderToStaticMarkup(
    <BookFlow provider={provider}>
      <TimeStep />
    </BookFlow>
  );

describe("time step when the availability read failed (ZMKT-55 review)", () => {
  it("says so, offers Try again, shows no days or times (and no endless 'Loading')", () => {
    failed = true;
    const html = render();
    expect(html).toContain("We couldn&#x27;t load available times.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("Loading days");
    expect(html).not.toContain("Loading times");
  });
  it("not failed, still loading: today's 'Loading' text, no error", () => {
    failed = false;
    const html = render();
    expect(html).not.toContain("couldn&#x27;t load available times");
    expect(html).toContain("Loading days");
  });
});
