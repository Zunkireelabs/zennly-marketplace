import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { renderBookingCancellation, sendBookingCancellation } from "./cancellation-email";

const ROW = {
  row_index: 0,
  booking_number: "BK-20261220-0003",
  service_name_snapshot: "Lash lift",
  therapist_name_snapshot: "Sami",
  date: "2026-12-20",
  start_time: "14:00:00",
  end_time: "15:00:00",
  final_amount: 2700,
};
const BASE = { profileFirstName: "Aarati", studioName: "Sami's", branchName: "Lazimpat", branchAddress: "Lazimpat Road", rows: [ROW] };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("renderBookingCancellation", () => {
  it("one service: subject, when, who, where, number", () => {
    const { subject, html, text } = renderBookingCancellation(BASE);
    expect(subject).toBe("Your booking is cancelled: Lash lift at Sami's");
    for (const s of ["Sun 20 Dec 2026", "2:00 – 3:00 PM", "Lazimpat Road", "BK-20261220-0003", "Your booking is cancelled, Aarati"]) expect(html).toContain(s);
    expect(text).toContain("With: Sami");
    expect(text).toContain("Where: Sami's, Lazimpat, Lazimpat Road");
  });

  it("a visit lists every service, in time order", () => {
    const second = { ...ROW, row_index: 1, booking_number: "BK-20261220-0004", service_name_snapshot: "Brow tint", therapist_name_snapshot: null, start_time: "15:00:00", end_time: "15:30:00" };
    const { subject, html, text } = renderBookingCancellation({ ...BASE, rows: [second, ROW] });
    expect(subject).toBe("Your booking is cancelled: 2 services at Sami's");
    expect(html.indexOf("Lash lift")).toBeGreaterThan(-1);
    expect(html.indexOf("Lash lift")).toBeLessThan(html.indexOf("Brow tint"));
    expect(text).toContain("2:00 PM Lash lift: with Sami\n3:00 PM Brow tint\n");
    expect(text).toContain("When: Sun 20 Dec 2026, 2:00 – 3:30 PM");
    expect(text).toContain("Booking nos. BK-20261220-0003, BK-20261220-0004");
    expect(html).toContain('<span style="white-space:nowrap">BK-20261220-0003</span>, <span style="white-space:nowrap">BK-20261220-0004</span>');
  });

  it("a visit on two days dates each service and shows no time range across them", () => {
    // row_index order is not time order: staff moved the first service to the later day.
    const first = { ...ROW, date: "2026-12-31", start_time: "15:00:00", end_time: "16:00:00" };
    const second = { ...ROW, row_index: 1, booking_number: "BK-20261220-0004", service_name_snapshot: "Brow tint", therapist_name_snapshot: null, date: "2026-12-28", start_time: "16:00:00", end_time: "16:30:00" };
    const { html, text } = renderBookingCancellation({ ...BASE, rows: [first, second] });
    expect(text).toContain("When: Mon 28 Dec 2026 and Thu 31 Dec 2026 (Kathmandu time)\n3:00 PM Lash lift: Thu 31 Dec 2026 · with Sami\n4:00 PM Brow tint: Mon 28 Dec 2026\n");
    expect(html).toContain(">Mon 28 Dec 2026 and Thu 31 Dec 2026</p>");
    expect(html).toMatch(/3:00 PM<.*Lash lift<br><span[^>]*>Thu 31 Dec 2026 · with Sami<\/span>/);
    expect(html).toMatch(/4:00 PM<.*Brow tint<br><span[^>]*>Mon 28 Dec 2026<\/span>/);
    // No combined range, in the body or the preheader.
    expect(html + text).not.toMatch(/\d:\d\d (?:[AP]M )?– /);
  });

  it("never mentions refunds or payment", () => {
    const { subject, html, text } = renderBookingCancellation(BASE);
    expect(subject + html + text).not.toMatch(/refund|paid|money|NPR/i);
  });

  it("escapes html, and an empty reply still renders", () => {
    expect(renderBookingCancellation({ ...BASE, studioName: "A <b>&</b> B" }).html).toContain("A &lt;b&gt;&amp;&lt;/b&gt; B");
    for (const rows of [undefined, [], [null]]) expect(renderBookingCancellation({ rows }).subject).toBe("Your booking is cancelled");
  });

  it("uses the booking email's layout: same hardening, same colours", () => {
    const { html } = renderBookingCancellation(BASE);
    expect(html).toContain('<meta name="color-scheme" content="light only">');
    for (const hex of ["#F0E6D3", "#FFFFFF", "#2F5229", "#F7F2E8", "#DCEBDC", "#1C1C1C"]) {
      expect(html).toContain(`background-color:${hex};background:${hex};background-image:linear-gradient(${hex},${hex})`);
    }
  });
});

describe("sendBookingCancellation", () => {
  it("sends once per key; a replay of the same key sends nothing", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    const f = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const args = { ...BASE, to: "a@example.com", onceKey: "u1:key-1" };
    await sendBookingCancellation(args);
    await sendBookingCancellation(args);
    expect(f).toHaveBeenCalledTimes(1);
    expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({ to: ["a@example.com"], subject: "Your booking is cancelled: Lash lift at Sami's" });
  });

  it("no address: nothing is sent", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await sendBookingCancellation({ ...BASE, to: null, onceKey: "u1:key-2" });
    expect(f).not.toHaveBeenCalled();
  });

  it("a Resend error rejects (the route catches it)", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 500 })));
    await expect(sendBookingCancellation({ ...BASE, to: "a@example.com", onceKey: "u1:key-3" })).rejects.toThrow("resend 500");
  });

  // ZMKT-133: the key is marked only after Resend accepted, so a failed send stays retryable.
  it("a send that fails, then the same cancel again: exactly one successful send", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    const f = vi.fn().mockResolvedValueOnce(new Response("down", { status: 500 })).mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const args = { ...BASE, to: "a@example.com", onceKey: "u1:key-retry" };
    await expect(sendBookingCancellation(args)).rejects.toThrow("resend 500");
    await sendBookingCancellation(args);
    expect(f).toHaveBeenCalledTimes(2);
    expect((await Promise.all(f.mock.results.map((r) => r.value))).filter((r: Response) => r.ok)).toHaveLength(1);
  });

  it("two concurrent calls with the same key while the send is pending: one send", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    let open!: (r: Response) => void;
    const f = vi.fn().mockReturnValue(new Promise<Response>((res) => (open = res)));
    vi.stubGlobal("fetch", f);
    const args = { ...BASE, to: "a@example.com", onceKey: "u1:key-race" };
    const both = Promise.all([sendBookingCancellation(args), sendBookingCancellation(args)]);
    await new Promise((r) => setTimeout(r, 0));
    open(new Response("{}", { status: 200 }));
    await both;
    expect(f).toHaveBeenCalledTimes(1);
  });
});
