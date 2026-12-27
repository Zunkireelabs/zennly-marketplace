import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("server-only", () => ({}));

const post = (headers: Record<string, string> = {}, lead: object = { form: "demo" }) =>
  new NextRequest("http://localhost/api/leads", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost", ...headers },
    body: JSON.stringify(lead),
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/leads", () => {
  it("answers 503 until EdgeX or email is configured", async () => {
    vi.stubEnv("EDGEX_API_KEY", "");
    vi.stubEnv("RESEND_API_KEY", "");
    expect((await POST(post())).status).toBe(503);
  });
  it.each([["demo", "book-a-call"], ["trial", "try-for-free"], ["contact", "contact-us"]])("sends the %s form to EdgeX with the key", async (form, slug) => {
    vi.stubEnv("EDGEX_API_KEY", "k");
    vi.stubEnv("RESEND_API_KEY", "");
    const fetched = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetched);
    expect((await POST(post({ "x-forwarded-for": "1.2.3.4" }, { form, full_name: "A" }))).status).toBe(200);
    expect(fetched.mock.calls[0][0]).toBe(`https://edgex.zunkireelabs.com/api/public/submit/zennly/${slug}`);
    expect(fetched.mock.calls[0][1].headers.Authorization).toBe("Bearer k");
    expect(JSON.parse(fetched.mock.calls[0][1].body)).toEqual({ full_name: "A" });
  });
  it("emails the team, and that alone counts as received", async () => {
    vi.stubEnv("EDGEX_API_KEY", "");
    vi.stubEnv("RESEND_API_KEY", "k");
    const fetched = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetched);
    const lead = { form: "demo", full_name: "A", email: "a@example.com", custom_fields: { business_name: "Lotus" } };
    expect((await POST(post({ "x-forwarded-for": "5.6.7.8" }, lead))).status).toBe(200);
    const sent = JSON.parse(fetched.mock.calls[0][1].body);
    expect(sent.to).toEqual(["info@zennly.io", "info@zunkireelabs.com"]);
    expect(sent.subject).toBe("New demo request: Lotus");
  });
  it("thanks the person who booked a demo, once, with no typed link in it", async () => {
    vi.stubEnv("EDGEX_API_KEY", "");
    vi.stubEnv("RESEND_API_KEY", "k");
    const fetched = vi.fn().mockImplementation(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetched);
    const lead = { form: "demo", full_name: "http://spam.example", email: "b@example.com" };
    await POST(post({ "x-forwarded-for": "9.9.9.9" }, lead));
    await POST(post({ "x-forwarded-for": "9.9.9.9" }, lead));
    const thanks = fetched.mock.calls.map((c) => JSON.parse(c[1].body)).filter((m) => m.to[0] === "b@example.com");
    expect(thanks).toHaveLength(1);
    expect(thanks[0].from).toMatch(/^(Yukta|Manjila) from Zennly <info@zennly\.io>$/);
    expect(thanks[0].text).toMatch(/^Hi there,/);
    expect(thanks[0].text).toContain("https://app.zennly.io/login");
    expect(thanks[0].html).toContain('href="https://app.zennly.io/login"');
    expect(thanks[0].html).not.toContain("spam.example");
    // No time is agreed yet, so the email must not say the demo is booked.
    expect(thanks[0].subject + thanks[0].text).not.toMatch(/booked/i);
  });
  it("sends no email for the trial follow-up", async () => {
    vi.stubEnv("EDGEX_API_KEY", "");
    vi.stubEnv("RESEND_API_KEY", "k");
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    expect((await POST(post({}, { form: "trial", full_name: "A", custom_fields: { lead_stage: "follow_up" } }))).status).toBe(503);
    expect(fetched).not.toHaveBeenCalled();
  });
  it("refuses another site", async () => {
    expect((await POST(post({ origin: "https://evil.example" }))).status).toBe(403);
  });
});
