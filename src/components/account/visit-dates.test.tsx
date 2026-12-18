import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LookupRow } from "@/lib/account/studio-lookup";

let bookings: LookupRow[] = [];
vi.mock("@/components/account/account-data-provider", () => ({
  useStudioHistory: () => ({
    connectedStudios: [studio],
    results: { s: { reachable: true, bookings } },
    loading: false,
    unreachable: false,
    reload: () => {},
  }),
}));
vi.mock("@/lib/auth/auth-provider", () => ({ useAuth: () => ({ user: { id: "u" }, openLogin: () => {} }) }));

import AppointmentsPage from "@/app/(marketplace)/account/appointments/page";
import type { ConnectedStudio } from "./account-data-provider";
import { CancelSheet } from "./cancel-sheet";

const studio = { slug: "s", name: "Stub Spa", city: "Kathmandu", image: "" } as unknown as ConnectedStudio;
const row = (service: string, date: string, start: string, end: string, status = "pending"): LookupRow => ({
  visit_id: "v",
  booking_number: service,
  service_name_snapshot: service,
  date,
  start_time: start,
  end_time: end,
  status,
});

afterEach(() => vi.useRealTimers());

/** The heading date, and the line under each service name. */
function card(rows: LookupRow[]) {
  vi.useFakeTimers({ now: new Date("2026-12-16T06:00:00Z") });
  bookings = rows;
  const html = renderToStaticMarkup(<AppointmentsPage />);
  return {
    heading: /<p class="font-semibold text-foreground">([^<]*)</.exec(html)?.[1],
    when: [...html.matchAll(/<p class="mt-0.5 text-sm text-muted-foreground">([^<]*)</g)].map((m) => m[1]),
  };
}

function sheet(rows: LookupRow[]) {
  return renderToStaticMarkup(
    <CancelSheet visit={{ key: "s:v", slug: "s", rows, active: rows }} studio={studio} state="ask" onClose={() => {}} onConfirm={() => {}} onLogIn={() => {}} onBookAgain={() => {}} />
  );
}

describe("a visit whose services are not all on one day", () => {
  it("heads the card with the live services' date, not a cancelled one's", () => {
    expect(
      card([row("A", "2026-12-28", "15:30", "16:00", "cancelled"), row("B", "2026-12-31", "15:00", "16:00"), row("C", "2026-12-31", "16:15", "17:00")])
    ).toEqual({ heading: "Thu 31 Dec 2026", when: ["Mon 28 Dec 2026 · 3:30 – 4:00 PM", "3:00 – 4:00 PM", "4:15 – 5:00 PM"] });
  });

  it("heads it with the earliest live service and dates the later one", () => {
    expect(card([row("B", "2026-12-31", "15:00", "16:00"), row("A", "2026-12-28", "15:30", "16:00")])).toEqual({
      heading: "Mon 28 Dec 2026",
      when: ["3:30 – 4:00 PM", "Thu 31 Dec 2026 · 3:00 – 4:00 PM"],
    });
  });

  it("a fully cancelled visit is headed by its first row", () => {
    expect(card([row("A", "2026-12-28", "15:30", "16:00", "cancelled"), row("B", "2026-12-28", "16:00", "17:00", "cancelled")])).toEqual({
      heading: "Mon 28 Dec 2026",
      when: ["3:30 – 4:00 PM", "4:00 – 5:00 PM"],
    });
  });

  it("the cancel sheet shows each service with its own date and time", () => {
    const html = sheet([row("Lash lift", "2026-12-28", "15:30", "16:00"), row("Brow tint", "2026-12-31", "15:00", "16:00")]);
    expect(html).toMatch(/Lash lift.*Mon 28 Dec 2026 · 3:30 – 4:00 PM.*Brow tint.*Thu 31 Dec 2026 · 3:00 – 4:00 PM/);
  });

  it("the cancel sheet is as before on one day", () => {
    const html = sheet([row("Lash lift", "2026-12-28", "15:30", "16:00"), row("Brow tint", "2026-12-28", "16:00", "17:00")]);
    expect(html).toContain('<p class="mt-0.5 text-sm text-muted-foreground">Mon 28 Dec 2026 at 3:30 PM</p><p class="mt-0.5 text-sm text-muted-foreground">Lash lift, Brow tint</p>');
  });
});
