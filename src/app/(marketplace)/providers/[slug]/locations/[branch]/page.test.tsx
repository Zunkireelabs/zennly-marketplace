import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("next/image", () => ({ default: () => null }));
const C = vi.hoisted(() => () => null);
vi.mock("@/components/layout/site-nav", () => ({ SiteNav: C }));
vi.mock("@/components/layout/footer", () => ({ Footer: C }));
const getProvider = vi.fn();
vi.mock("@/lib/providers-data", () => ({ getProvider: (...a: unknown[]) => getProvider(...a) }));
const fetchLiveServices = vi.fn();
vi.mock("@/lib/booking/engine-live-services", () => ({ fetchLiveServices: (...a: unknown[]) => fetchLiveServices(...a) }));

import BranchPage from "./page";

// ZMKT-141: the branch's address, phone, hours and directions are bookX's. A failed read shows none of them.
const THAMEL = "12c76ce0-5bc1-422a-a2bf-cd1927fc81cc";
const branch = {
  id: THAMEL,
  name: "Thamel, Kathmandu", // bookX's name differs from the page's; match is by id only
  address: "Paryatan Marg 12, Thamel, Kathmandu",
  phone: "+977-1-0000000",
  mapsUrl: "https://share.google/abc",
  photoUrl: null,
  isActive: true,
  openTime: null,
  closeTime: null,
  onlineBookingCapacity: null,
  advanceBookingDays: null,
};
const hours = { weekly: [], openTime: "10:00:00", closeTime: "19:00:00" };
const live = (details: unknown) => ({ services: [], serviceCategories: [], fromPrice: 0, branchHours: null, branchDetails: details, seed: null, cancelCutoffHours: null });

const render = async () => {
  const el = await BranchPage({ params: Promise.resolve({ slug: "nuad-thai-spa", branch: "thamel" }) });
  return renderToStaticMarkup(el);
};

beforeEach(() => {
  getProvider.mockReset().mockResolvedValue({ slug: "nuad-thai-spa", name: "Nuad Thai Spa", engineProviderId: "nuad", services: [] });
  fetchLiveServices.mockReset();
});

describe("branch page", () => {
  it("shows bookX's address, phone, hours and Map link, and publishes them as structured data", async () => {
    fetchLiveServices.mockResolvedValue(live([{ branch, hours }]));
    const html = await render();
    expect(html).toContain("Paryatan Marg 12, Thamel, Kathmandu");
    expect(html).toContain('href="tel:+977-1-0000000"');
    expect(html).toContain("10:00 am – 7:00 pm");
    expect(html).toContain('href="https://share.google/abc"');
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1].replace(/\\u003c/g, "<"));
    const business = ld["@graph"][0];
    expect(business).toMatchObject({ telephone: "+977-1-0000000", hasMap: "https://share.google/abc", openingHours: ["Mo-Su 10:00-19:00"] });
    expect(business.address.streetAddress).toBe("Paryatan Marg 12, Thamel, Kathmandu");
  });

  it("bookX read failed: none of address, phone, hours or directions, and no old copy", async () => {
    fetchLiveServices.mockResolvedValue(null);
    const html = await render();
    expect(html).not.toMatch(/Marg 12|tel:|Opening hours|Get directions|Panipokhari|\+977/);
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1].replace(/\\u003c/g, "<"));
    const business = ld["@graph"][0];
    expect(business.telephone).toBeUndefined();
    expect(business.hasMap).toBeUndefined();
    expect(business.openingHours).toBeUndefined();
    expect(business.address.streetAddress).toBeUndefined();
    expect(html).toContain("Book at Thamel");
  });

  it("a branch bookX doesn't list (id not found) shows none of them either", async () => {
    fetchLiveServices.mockResolvedValue(live([{ branch: { ...branch, id: "other" }, hours }]));
    expect(await render()).not.toMatch(/Marg 12|tel:|Get directions/);
  });

  it("no Map link: Get directions falls back to the name + address search", async () => {
    fetchLiveServices.mockResolvedValue(live([{ branch: { ...branch, mapsUrl: null }, hours: null }]));
    const html = await render();
    expect(html).toContain("https://www.google.com/maps/search/?api=1&amp;query=Nuad%20Thai%20Spa%2C%20Paryatan%20Marg");
    expect(html).not.toContain("Opening hours");
  });

  it("booking switch off: the branch still shows bookX's address (the read always asks for branch details)", async () => {
    vi.stubEnv("NEXT_PUBLIC_ENGINE_BOOKING", "off");
    // Like the real read: branch details only come back when asked for with scopeToBranches.
    fetchLiveServices.mockImplementation(async (_org: string, o?: { scopeToBranches?: boolean }) => live(o?.scopeToBranches ? [{ branch, hours }] : null));
    const html = await render();
    vi.unstubAllEnvs();
    expect(html).toContain("Paryatan Marg 12, Thamel, Kathmandu");
    expect(fetchLiveServices).toHaveBeenCalledWith("nuad", { scopeToBranches: true });
  });

  // ZMKT-177: services and prices are the live read's, cut to this branch. Never the stored copy.
  const svc = (id: string, name: string, category: string, price: number) => ({ id, name, category, price, durations: [60], description: "" });
  const stored = [svc("off", "Switched Off Shading", "Shading", 31999), svc("thai", "Thai Massage", "Massage", 1111)];
  const offered = [
    svc("thai", "Thai Massage", "Massage", 2500),
    svc("else", "Other Branch Facial", "Facial", 3000),
    svc("cut", "Excluded Haircut", "Hair", 900),
    svc("gift", "Gift Voucher", "Gifts", 5000),
  ];
  const seed = (branchId: string) => ({
    branches: [{ ...branch, id: branchId }],
    excludedByBranch: { [branchId]: ["Hair"] },
    links: [{ service_id: "else", branch_id: "other" }],
    services: offered.map((o) => ({ id: o.id, name: o.name, category: o.category, priceNpr: o.price, durationMinutes: 60, description: null, isCombo: false })),
  });
  const withStored = (slug: string) => getProvider.mockResolvedValue({ slug, name: "Studio", engineProviderId: "x", services: stored });
  const offers = (html: string) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1].replace(/\\u003c/g, "<"))["@graph"][0].makesOffer;

  it("lists only what bookX offers at this branch, at the live price, in the list, FAQ and structured data", async () => {
    withStored("nuad-thai-spa");
    fetchLiveServices.mockResolvedValue({ ...live(null), services: offered, seed: seed(THAMEL) });
    const html = await render();
    expect(html).toContain("Thai Massage at NPR 2,500");
    expect(html).not.toMatch(/Shading|1,111|Other Branch Facial|Excluded Haircut|Voucher/);
    expect(offers(html)).toEqual([{ "@type": "Offer", price: 2500, priceCurrency: "NPR", itemOffered: { "@type": "Service", name: "Thai Massage" } }]);
  });

  it("a one-outlet studio (no branch id) uses bookX's only branch", async () => {
    withStored("sami-s-brow-and-lashes");
    fetchLiveServices.mockResolvedValue({ ...live(null), services: offered, seed: seed("sami-only") });
    const el = await BranchPage({ params: Promise.resolve({ slug: "sami-s-brow-and-lashes", branch: "lazimpat" }) });
    expect(renderToStaticMarkup(el)).toContain("Thai Massage at NPR 2,500");
  });

  it.each([
    ["bookX read failed", null],
    ["no seed", { ...live(null), services: offered }],
    ["branch not in bookX", { ...live(null), services: offered, seed: seed("other-id") }],
  ])("%s: no services or prices, not the stored ones", async (_why, value) => {
    withStored("nuad-thai-spa");
    fetchLiveServices.mockResolvedValue(value);
    const html = await render();
    expect(html).not.toMatch(/NPR \d|Services and prices|How much does|Shading|Thai Massage at/);
    expect(offers(html)).toBeUndefined();
  });
});
