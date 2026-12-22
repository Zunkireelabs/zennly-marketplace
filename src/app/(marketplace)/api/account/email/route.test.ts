import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const getSession = vi.fn();
const fetchMock = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/account/server", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => ({ auth: { getSession: () => getSession() } }) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseConfig: () => ({ url: "http://gotrue.test", key: "anon-key" }) }));

import { POST } from "./route";

function req(body: unknown): NextRequest {
  const r = new Request("http://localhost/api/account/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "http://localhost", host: "localhost" },
    body: JSON.stringify(body),
  });
  return Object.assign(r, { nextUrl: new URL(r.url) }) as unknown as NextRequest;
}

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue({ id: "u1", email: "old@example.com" });
  getSession.mockReset().mockResolvedValue({ data: { session: { access_token: "user-token" } } });
  fetchMock.mockReset().mockResolvedValue(Response.json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("POST /api/account/email", () => {
  it("asks for the change with the user's own token and no PKCE challenge", async () => {
    const res = await POST(req({ email: "new@example.com" }));
    expect(res.status).toBe(200);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://gotrue.test/auth/v1/user");
    expect(init.method).toBe("PUT");
    expect(init.headers).toMatchObject({ apikey: "anon-key", Authorization: "Bearer user-token" });
    // Exactly the address: a code_challenge here makes the first code reusable (ZMKT-77).
    expect(JSON.parse(init.body)).toEqual({ email: "new@example.com" });
  });

  it("maps a rate limit to cooldown", async () => {
    fetchMock.mockResolvedValue(Response.json({ error_code: "over_email_send_rate_limit" }, { status: 429 }));
    const res = await POST(req({ email: "new@example.com" }));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatchObject({ code: "cooldown", retryAfterMs: 60_000 });
  });

  it.each([
    ["a refused address", () => fetchMock.mockResolvedValue(Response.json({ error_code: "email_exists" }, { status: 422 }))],
    ["a network failure", () => fetchMock.mockRejectedValue(new Error("offline"))],
  ])("maps %s to the same generic message", async (_, arrange) => {
    arrange();
    const res = await POST(req({ email: "new@example.com" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toEqual({ code: "invalid_input", message: "We can't use that address. Try another." });
  });

  it("ZAPP-9: an app call uses its own token, having no stored session", async () => {
    const r = req({ email: "new@example.com" });
    r.headers.set("authorization", "Bearer app.access.token");
    vi.stubEnv("APP_API_ENABLED", "on");
    expect((await POST(r)).status).toBe(200);
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ Authorization: "Bearer app.access.token" });
    expect(getSession).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
