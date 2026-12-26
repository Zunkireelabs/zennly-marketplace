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

  it("ZMKT-141: Where row has a Get directions link, the branch's Map link when set, else the name + address search", () => {
    const withLink = renderBookingConfirmation({ ...BASE, branchMapsUrl: "https://share.google/XMxeeHsqq5K2tQAOP" });
    expect(withLink.html).toContain('<a href="https://share.google/XMxeeHsqq5K2tQAOP"');
    expect(withLink.html).toContain("Get directions");
    expect(withLink.text).toContain("Get directions: https://share.google/XMxeeHsqq5K2tQAOP");
    const search = renderBookingConfirmation({ ...BASE, branchMapsUrl: null });
    expect(search.html).toContain('<a href="https://www.google.com/maps/search/?api=1&amp;query=Himalayan%20Serenity%20Spa%2C%20Lazimpat%20Road');
    expect(search.text).toContain("Get directions: https://www.google.com/maps/search/?api=1&query=Himalayan%20Serenity%20Spa");
    const bad = renderBookingConfirmation({ ...BASE, branchMapsUrl: "javascript:alert(1)" });
    expect(bad.html + bad.text).not.toContain("javascript:");
    expect(bad.html).toContain("google.com/maps/search");
  });

  it("ZMKT-141: no address and no Map link: no directions link", () => {
    const { html, text } = renderBookingConfirmation({ ...BASE, branchAddress: null });
    expect(html + text).not.toContain("Get directions");
  });

  describe("ZMKT-145: only Get directions looks like a link", () => {
    const whereRow = (html: string) => html.match(/Where<\/td>[\s\S]*?<\/tr>/)![0];
    const PLAIN = /text-decoration:none/;

    it("with a Map link: name and address sit inside anchors to it, styled as plain text (no blue)", () => {
      const row = whereRow(renderBookingConfirmation({ ...BASE, branchMapsUrl: "https://share.google/x" }).html);
      const anchors = [...row.matchAll(/<a href="([^"]*)" style="([^"]*)">(.*?)<\/a>/g)];
      expect(anchors).toHaveLength(3);
      expect(anchors.every((a) => a[1] === "https://share.google/x" && PLAIN.test(a[2]))).toBe(true);
      expect(anchors[0][3]).toBe("Himalayan Serenity Spa &middot; Lazimpat");
      expect(anchors[1][3]).toBe("Lazimpat Road, Kathmandu 44600");
      expect(anchors[0][2]).not.toMatch(/#0000ee|blue|#1a0dab|#15c|underline/i);
      expect(anchors[1][2]).not.toMatch(/#0000ee|blue|#1a0dab|#15c|underline/i);
    });

    it("no Map link but an address: the same, pointing at the name + address search", () => {
      const row = whereRow(renderBookingConfirmation({ ...BASE, branchMapsUrl: null }).html);
      expect(row.match(/<a href="https:\/\/www\.google\.com\/maps\/search/g)).toHaveLength(3);
    });

    it("no address and no Map link: no anchor in the Where row, name stays plain text", () => {
      const row = whereRow(renderBookingConfirmation({ ...BASE, branchAddress: null, branchMapsUrl: null }).html);
      expect(row).not.toContain("<a ");
      expect(row).toContain("Himalayan Serenity Spa &middot; Lazimpat");
    });

    it("Get directions → is unchanged, and the plain-text part has no extra links", () => {
      const { html, text } = renderBookingConfirmation({ ...BASE, branchMapsUrl: "https://share.google/x" });
      expect(whereRow(html)).toContain('<a href="https://share.google/x" style="font-weight:700;font-size:13px;color:#3F6839;text-decoration:none">Get directions &rarr;</a>');
      expect(text).toContain("Where: Himalayan Serenity Spa, Lazimpat, Lazimpat Road, Kathmandu 44600");
      expect(text).not.toContain("<a ");
    });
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
    // ZMKT-133: Resend dedupes a replay after a lost answer, as the cancellation email does.
    expect(f.mock.calls[0][1].headers).toStrictEqual({ Authorization: "Bearer k", "Content-Type": "application/json", "Idempotency-Key": "booking-confirm/req-dup" });
  });

  it("the Idempotency-Key is cut to Resend's 256 characters", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    const f = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    await sendBookingConfirmation({ ...args, clientRequestId: "x".repeat(300) });
    expect(f.mock.calls[0][1].headers["Idempotency-Key"]).toBe(`booking-confirm/${"x".repeat(300)}`.slice(0, 256));
  });

  it("a Resend error rejects (the route catches it)", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("nope", { status: 422 })));
    await expect(sendBookingConfirmation({ ...args, clientRequestId: "req-422" })).rejects.toThrow(/resend 422/);
  });

  // ZMKT-133: the request id is marked only after Resend accepted, so a failed send stays retryable.
  it("a send that fails, then the same request again: exactly one successful send", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    const f = vi.fn().mockResolvedValueOnce(new Response("down", { status: 500 })).mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    await expect(sendBookingConfirmation({ ...args, clientRequestId: "req-retry" })).rejects.toThrow(/resend 500/);
    await sendBookingConfirmation({ ...args, clientRequestId: "req-retry" });
    expect(f).toHaveBeenCalledTimes(2);
    expect((await Promise.all(f.mock.results.map((r) => r.value))).filter((r: Response) => r.ok)).toHaveLength(1);
  });

  it("two concurrent calls with the same request id while the send is pending: one send", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    let open!: (r: Response) => void;
    const f = vi.fn().mockReturnValue(new Promise<Response>((res) => (open = res)));
    vi.stubGlobal("fetch", f);
    const both = Promise.all([sendBookingConfirmation({ ...args, clientRequestId: "req-race" }), sendBookingConfirmation({ ...args, clientRequestId: "req-race" })]);
    await new Promise((r) => setTimeout(r, 0));
    open(new Response("{}", { status: 200 }));
    await both;
    expect(f).toHaveBeenCalledTimes(1);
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

  it("reads name, address and Map link; any failure gives null", async () => {
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://e.test");
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
    const id = "11111111-1111-4111-8111-111111111111";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify([{ name: "Lazimpat", address: "Road 1", maps_url: "https://share.google/x" }]))));
    expect(await fetchBranchLines(id)).toEqual({ name: "Lazimpat", address: "Road 1", mapsUrl: "https://share.google/x" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    expect(await fetchBranchLines(id)).toBeNull();
  });
});

describe("ZMKT-87 a visit's email (B10)", () => {
  const row = (row_index: number, name: string, start: string, end: string, therapist_id: string | null, final_amount: number) => ({
    row_index,
    booking_number: `BK-${row_index + 1}`,
    service_name_snapshot: name,
    therapist_id,
    date: "2026-12-20",
    start_time: start,
    end_time: end,
    final_amount,
  });
  const PERSON = "33333333-3333-4333-8333-333333333333";
  const visit = { total: 1350, rows: [row(1, "Lip Threading", "11:45:00", "12:00:00", null, 150), row(0, "Manicure", "11:00:00", "11:45:00", PERSON, 1200)] };
  const input = { ...BASE, booking: visit };

  it("lists every service with its time, person and price, then the total", () => {
    const { subject, html, text } = renderBookingConfirmation({ ...input, staffNames: { [PERSON]: "Sita Gurung" } });
    expect(subject).toBe("You're booked: 2 services at Himalayan Serenity Spa");
    for (const body of [html, text]) {
      for (const part of ["Manicure", "Lip Threading", "with Sita Gurung", "The studio will assign someone", "NPR 1,200", "NPR 150", "NPR 1,350", "BK-1, BK-2"]) {
        expect(body).toContain(part);
      }
      expect(body.indexOf("Manicure")).toBeLessThan(body.indexOf("Lip Threading"));
      expect(body).not.toContain("Any professional");
    }
    expect(text).toContain("11:00 AM Manicure: with Sita Gurung · NPR 1,200");
    expect(text).toContain("Total: NPR 1,350");
  });

  it("a name it couldn't read is never shown as the studio's pick", () => {
    expect(renderBookingConfirmation(input).text).toContain("with your chosen professional");
  });

  it("is sent once, with the names read from bookX", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.test");
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("public_get_bookable_therapists")
        ? new Response(JSON.stringify([{ id: PERSON, name: "Sita Gurung" }]))
        : new Response("{}")
    );
    vi.stubGlobal("fetch", fetchMock);
    const args = { ...input, to: "a@example.com", clientRequestId: "visit-1", orgSlug: "o", branchId: "11111111-1111-4111-8111-111111111111" };
    await sendBookingConfirmation(args);
    await sendBookingConfirmation(args);
    const sends = fetchMock.mock.calls.filter((c) => c[0] === "https://api.resend.com/emails");
    expect(sends).toHaveLength(1);
    expect((sends[0] as unknown as [string, { body: string }])[1].body).toContain("with Sita Gurung");
  });
});

describe("the online-cancel deadline (ZMKT-110)", () => {
  const future = { ...BOOKING, date: "2099-12-12" };
  const settings = (body: unknown, ok = true) => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_URL", "https://engine.test");
    vi.stubEnv("NEXT_PUBLIC_BOOK_SPA_ENGINE_ANON_KEY", "anon");
    const f = vi.fn(async (url: string, init: RequestInit) => {
      void init;
      return url.startsWith("https://engine.test") ? new Response(JSON.stringify(body), { status: ok ? 200 : 500 }) : new Response("{}");
    });
    vi.stubGlobal("fetch", f);
    return f;
  };
  const sent = (f: ReturnType<typeof settings>) => JSON.parse(f.mock.calls.find((c) => c[0] === "https://api.resend.com/emails")![1].body as string);

  it("on: the studio's hours are in the html and the text", async () => {
    const f = settings({ customer_cancel: { enabled: true, cutoff_hours: 12 } });
    await sendBookingConfirmation({ to: "a@example.com", booking: future, orgSlug: "samis", clientRequestId: "req-cancel-on" });
    expect(f.mock.calls[0][0]).toBe("https://engine.test/rest/v1/rpc/public_get_online_booking_settings");
    expect(sent(f).html).toContain("You can cancel online up to 12 hours before.");
    expect(sent(f).text).toContain("You can cancel online up to 12 hours before.\nView my appointment:");
  });

  it("already past the deadline: says so", () => {
    const { html, text } = renderBookingConfirmation({ booking: { ...BOOKING, date: "2020-01-01" }, cancelCutoffHours: 12 });
    expect(html).toContain("This booking can&#39;t be cancelled online. To cancel, contact the studio.");
    expect(text).toContain("This booking can't be cancelled online. To cancel, contact the studio.");
  });

  it("a visit counts from its first service", () => {
    const rows = [{ row_index: 1, date: "2099-12-12", start_time: "18:00:00" }, { row_index: 0, date: "2099-12-12", start_time: "16:00:00" }];
    expect(renderBookingConfirmation({ booking: { rows }, cancelCutoffHours: 0 }).text).toContain("You can cancel online until it starts.");
  });

  it.each([
    ["off", { customer_cancel: { enabled: false, cutoff_hours: 12 } }, true, "off"],
    ["key missing", { multi_service_bookings: true }, true, "missing"],
    ["read failed", {}, false, "failed"],
  ])("%s: the email is exactly today's", async (_name, body, ok, id) => {
    const f = settings(body, ok);
    await sendBookingConfirmation({ to: "a@example.com", booking: future, orgSlug: "samis", clientRequestId: `req-cancel-${id}` });
    expect(sent(f).html).toBe(renderBookingConfirmation({ booking: future }).html);
    expect(sent(f).html + sent(f).text).not.toMatch(/cancel/i);
  });

  it.each([
    ["on", "You can cancel or reschedule online up to 12 hours before."],
    ["", "You can cancel online up to 12 hours before."],
  ])("ZMKT-178: RESCHEDULE_ENABLED=%j decides whether rescheduling is mentioned", async (flag, words) => {
    vi.stubEnv("RESCHEDULE_ENABLED", flag);
    const side = { enabled: true, cutoff_hours: 12 };
    const f = settings({ customer_cancel: side, customer_reschedule: side });
    await sendBookingConfirmation({ to: "a@example.com", booking: future, orgSlug: "samis", clientRequestId: `req-move-${flag}` });
    expect(sent(f).text).toContain(`${words}\nView my appointment:`);
  });
});
