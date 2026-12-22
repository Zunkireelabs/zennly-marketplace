import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const verifyOtp = vi.fn();
const signOut = vi.fn();
const upsert = vi.fn();
const syncEmailToStudios = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("@/lib/account/server", () => ({
  getSessionUser: () => getSessionUser(),
  getAuthUser: async (u: { email: string }) => ({ email: u.email }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServer: async () => ({ auth: { verifyOtp: (a: unknown) => verifyOtp(a), signOut: (a: unknown) => signOut(a) } }),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { profileFactor: { upsert: (a: unknown) => upsert(a) } } }));
vi.mock("@/lib/account/contact-sync", () => ({ syncEmailToStudios: (...a: unknown[]) => syncEmailToStudios(...a) }));

import { POST } from "./route";

const CURRENT = "old@example.com";
const NEW = "new@example.com";

function req(body: unknown): NextRequest {
  const r = new Request("http://localhost/api/account/email/verify", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin: "http://localhost", host: "localhost" },
    body: JSON.stringify(body),
  });
  return Object.assign(r, { nextUrl: new URL(r.url) }) as unknown as NextRequest;
}

const wrong = { data: { user: null, session: null }, error: { status: 403, code: "otp_expired" } };
const firstLeg = { data: { user: null, session: null }, error: null };
const sentTo = () => verifyOtp.mock.calls.map(([a]) => (a as { email: string }).email);

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue({ id: "u1", email: CURRENT, new_email: NEW });
  verifyOtp.mockReset();
  signOut.mockReset().mockResolvedValue({});
  upsert.mockReset().mockResolvedValue({});
  syncEmailToStudios.mockReset().mockResolvedValue(undefined);
});

describe("POST /api/account/email/verify", () => {
  it("a code for the current address passes on the first try", async () => {
    verifyOtp.mockResolvedValueOnce(firstLeg);
    const res = await POST(req({ code: "123456" }));
    expect(await res.json()).toEqual({ ok: true, data: { complete: false, confirmed: "current" } });
    expect(sentTo()).toEqual([CURRENT]);
    expect(verifyOtp).toHaveBeenCalledWith({ email: CURRENT, token: "123456", type: "email_change" });
  });

  it("a code for the new address passes after the current one fails", async () => {
    verifyOtp.mockResolvedValueOnce(wrong).mockResolvedValueOnce(firstLeg);
    const res = await POST(req({ code: "654321", email: "ignored@legacy.test" }));
    expect(await res.json()).toEqual({ ok: true, data: { complete: false, confirmed: "new" } });
    expect(sentTo()).toEqual([CURRENT, NEW]);
  });

  it("both failing gives invalid_code with the new message", async () => {
    verifyOtp.mockResolvedValue(wrong);
    const res = await POST(req({ code: "000000" }));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatchObject({ code: "invalid_code", message: "That code didn't work. Check it and try again." });
    expect(sentTo()).toEqual([CURRENT, NEW]);
  });

  it("a 429 on the first try returns locked without a second call", async () => {
    verifyOtp.mockResolvedValueOnce({ data: { user: null, session: null }, error: { status: 429 } });
    const res = await POST(req({ code: "123456" }));
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe("locked");
    expect(verifyOtp).toHaveBeenCalledTimes(1);
  });

  it("no pending new_email gives 400 and verifies nothing", async () => {
    getSessionUser.mockResolvedValue({ id: "u1", email: CURRENT, new_email: undefined });
    const res = await POST(req({ code: "123456" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe("No email change is pending. Start again.");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("the completing leg runs the unchanged completion path", async () => {
    verifyOtp.mockResolvedValueOnce(wrong).mockResolvedValueOnce({
      data: { user: { id: "u1", email: NEW }, session: {} },
      error: null,
    });
    const res = await POST(req({ code: "654321" }));
    expect(await res.json()).toEqual({ ok: true, data: { complete: true, user: { email: NEW } } });
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(syncEmailToStudios).toHaveBeenCalledWith(CURRENT, NEW);
    expect(signOut).toHaveBeenCalledWith({ scope: "others" });
  });

  it("ZAPP-9: only an app call is handed the new session; a website reply holds no token", async () => {
    const completed = {
      data: { user: { id: "u1", email: NEW }, session: { access_token: "a.b.c", refresh_token: "refresh-1", expires_at: 123 } },
      error: null,
    };
    verifyOtp.mockResolvedValue(completed);

    const website = await (await POST(req({ code: "654321" }))).text();
    expect(website).not.toContain("a.b.c");
    expect(website).not.toContain("refresh-1");
    expect(JSON.parse(website).data).not.toHaveProperty("session");

    vi.stubEnv("APP_API_ENABLED", "on");
    const r = req({ code: "654321" });
    r.headers.set("authorization", "Bearer old.access.token");
    expect((await (await POST(r)).json()).data.session).toEqual({ accessToken: "a.b.c", refreshToken: "refresh-1", expiresAt: 123 });
    vi.unstubAllEnvs();
  });
});
