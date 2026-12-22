import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getUser } }) }));
vi.mock("@/lib/supabase/config", () => ({ supabaseConfig: () => ({ url: "http://gotrue.test", key: "anon-key" }), SESSION_COOKIE_OPTIONS: {} }));

import { proxy } from "./proxy";

const TOKEN = "Bearer aaa.bbb.ccc";
const call = (path: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`http://localhost${path}`, { headers: { host: "localhost", cookie: "sb=x", ...headers } }));
/** The request headers NextResponse.next() hands on are listed in x-middleware-override-headers. */
const passedOn = (res: Response) => res.headers.get("x-middleware-override-headers")?.split(",") ?? [];

beforeEach(() => {
  getUser.mockReset().mockResolvedValue({});
  vi.stubEnv("APP_API_ENABLED", "on");
});
afterEach(() => vi.unstubAllEnvs());

describe("proxy, app calls", () => {
  it.each(["/api/auth/me", "/api/booking/create", "/api/app/v1/anything"])("passes %s on without the cookie or a refresh", async (path) => {
    const res = await call(path, { authorization: TOKEN });
    expect(res.status).toBe(200);
    expect(passedOn(res)).toContain("authorization");
    expect(passedOn(res)).not.toContain("cookie");
    expect(getUser).not.toHaveBeenCalled();
  });

  it.each([
    ["off", "/api/saved", TOKEN, {}, 403, "APP_API_OFF"],
    ["on", "/api/saved", "Basic YTpi", {}, 401, "BAD_TOKEN"],
    ["on", "/api/saved", TOKEN, { origin: "https://elsewhere.example" }, 403, "BAD_ORIGIN"],
    ["on", "/api/auth/signout", TOKEN, {}, 403, "NOT_FOR_APP"],
    ["on", "/api/otp/send", TOKEN, {}, 403, "NOT_FOR_APP"],
  ])("switch %s, %s, %s: refused", async (flag, path, authorization, extra, status, code) => {
    vi.stubEnv("APP_API_ENABLED", flag);
    const res = await call(path, { authorization, ...extra });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({ ok: false, code });
    expect(getUser).not.toHaveBeenCalled();
  });

  it("leaves a website call as it was: cookie kept, session refreshed", async () => {
    const res = await call("/api/auth/signout");
    expect(res.status).toBe(200);
    expect(getUser).toHaveBeenCalledTimes(1);
  });
});
