import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchBranchLines, renderBookingConfirmation, sendBookingConfirmation } from "./confirmation-email";

const BOOKING = {
  id: "b1",
  booking_number: "BK-20481",
  date: "2026-12-12",
  start_time: "16:30:00",
  end_time: "17:30:00",
  service_name_snapshot: "Deep Tissue Massage",
  therapist_name_snapshot: null,
  final_amount: 3500,
};
const BASE = { profileFirstName: "Aarati", studioName: "Himalayan Serenity Spa", branchName: "Lazimpat", branchAddress: "Lazimpat Road, Kathmandu 44600", booking: BOOKING };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("renderBookingConfirmation", () => {
  it("light-only hardening: meta hints, and every coloured block sets bgcolor + background-color + gradient", () => {
    const { html } = renderBookingConfirmation(BASE);
    expect(html).toContain('<meta name="color-scheme" content="light only">');
    expect(html).toContain('<meta name="supported-color-schemes" content="light">');
    expect(html).toContain(":root{color-scheme:light only;supported-color-schemes:light}");
    for (const hex of ["#F0E6D3", "#FFFFFF", "#2F5229", "#F7F2E8", "#DCEBDC", "#1C1C1C"]) {
      expect(html).toContain(`background-color:${hex};background:${hex};background-image:linear-gradient(${hex},${hex})`);
    }
    expect(html).toMatch(/<td align="center" bgcolor="#1C1C1C"[^>]*><a href=/);
    expect(html).toMatch(/<td align="center" bgcolor="#2F5229"/);
  });

  it("named therapist: shows them, no 'any professional' wording", () => {
    const { html, text } = renderBookingConfirmation({ ...BASE, booking: { ...BOOKING, therapist_name_snapshot: "Sita Gurung" } });
    expect(html).toContain("Sita Gurung");
    expect(html).not.toContain("Any professional");
    expect(text).toContain("With: Sita Gurung");
  });

  it("any professional: says the studio will assign one", () => {
    const { html, text } = renderBookingConfirmation(BASE);
    expect(html).toContain("Any professional");
    expect(html).toContain("The studio will assign one");
    expect(text).toContain("Any professional");
  });

  it("full booking: subject, when, duration from end minus start, NPR only in the grey line, never 'paid'", () => {
    const { subject, html, text } = renderBookingConfirmation(BASE);
    expect(subject).toBe("You're booked: Deep Tissue Massage at Himalayan Serenity Spa");
    expect(html).toContain("Sat 12 Dec 2026");
    expect(html).toContain("4:30 – 5:30 PM");
    expect(html).toContain("1 hr");
    expect(html).toContain("BK-20481");
    expect(html.match(/NPR/g)).toHaveLength(1);
    expect(html).toContain("NPR 3,500");
    expect(html).toContain("You&rsquo;re booked, Aarati");
    expect(html + text).not.toMatch(/paid/i);
  });

  it("missing branch address / branch: leaves those lines out, keeps the studio", () => {
    const noAddr = renderBookingConfirmation({ ...BASE, branchAddress: null });
    expect(noAddr.html).toContain("Himalayan Serenity Spa &middot; Lazimpat");
    expect(noAddr.html).not.toContain("Lazimpat Road");
    const noBranch = renderBookingConfirmation({ ...BASE, branchName: null, branchAddress: null });
    expect(noBranch.html).toContain("Where");
    expect(noBranch.html).not.toContain("&middot; Lazimpat");
  });

  it("first name: profile first name, else first word of the form name, else none", () => {
    expect(renderBookingConfirmation({ ...BASE, profileFirstName: null, formName: "Asha Rai" }).html).toContain("You&rsquo;re booked, Asha<");
    const none = renderBookingConfirmation({ ...BASE, profileFirstName: null, formName: "" });
    expect(none.html).toContain("You&rsquo;re booked</h1>");
    expect(none.text.startsWith("Hi there,")).toBe(true);
  });

  it("an almost empty response still renders, and html is escaped", () => {
    const { html } = renderBookingConfirmation({ booking: {}, studioName: "A <b>&</b> B", profileFirstName: "<i>x</i>" });
    expect(html).toContain("A &lt;b&gt;&amp;&lt;/b&gt; B");
    expect(html).not.toContain("<i>x</i>");
    expect(html).not.toContain("NPR");
  });
});

describe("sendBookingConfirmation", () => {
  const args = { ...BASE, to: "a@example.com", clientRequestId: "req-1" };

  it("null email: nothing is sent", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await sendBookingConfirmation({ ...args, to: null, clientRequestId: "req-null" });
    expect(f).not.toHaveBeenCalled();
  });

  it("no RESEND_API_KEY: logs only, no network", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    await sendBookingConfirmation({ ...args, clientRequestId: "req-nokey" });
    expect(f).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("sends once to Resend; a repeat of the same request id sends nothing", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    const f = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    await sendBookingConfirmation({ ...args, clientRequestId: "req-dup" });
    await sendBookingConfirmation({ ...args, clientRequestId: "req-dup" });
    expect(f).toHaveBeenCalledTimes(1);
    expect(f.mock.calls[0][0]).toBe("https://api.resend.com/emails");
    expect(JSON.parse(f.mock.calls[0][1].body).to).toEqual(["a@example.com"]);
  });

  it("a Resend error rejects (the route catches it)", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 422 })));
    await expect(sendBookingConfirmation({ ...args, clientRequestId: "req-422" })).rejects.toThrow(/resend 422/);
  });
});

describe("fetchBranchLines", () => {
  it("rejects a non-uuid id without any request", async () => {
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://e.test");
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await fetchBranchLines("x&select=*")).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("reads name and address; any failure gives null", async () => {
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://e.test");
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
    const id = "11111111-1111-4111-8111-111111111111";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify([{ name: "Lazimpat", address: "Road 1" }]))));
    expect(await fetchBranchLines(id)).toEqual({ name: "Lazimpat", address: "Road 1" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    expect(await fetchBranchLines(id)).toBeNull();
  });
});
