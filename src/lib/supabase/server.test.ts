import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const createServerClient = vi.fn((...args: unknown[]) => args);
const cookies = vi.fn();
let requestHeaders = new Headers();

vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", () => ({ createServerClient: (...a: unknown[]) => createServerClient(...a) }));
vi.mock("next/headers", () => ({ cookies: () => cookies(), headers: async () => requestHeaders }));
vi.mock("./config", () => ({ supabaseConfig: () => ({ url: "http://gotrue.test", key: "anon-key" }), SESSION_COOKIE_OPTIONS: {} }));

import { createSupabaseServer } from "./server";

type Options = { cookies: { getAll: () => unknown[] }; global?: { headers: Record<string, string> } };
const options = () => createServerClient.mock.calls[0][2] as Options;

beforeEach(() => {
  createServerClient.mockClear();
  cookies.mockReset().mockResolvedValue({ getAll: () => [{ name: "sb", value: "x" }] });
});
afterEach(() => vi.unstubAllEnvs());

describe("createSupabaseServer", () => {
  it("uses the cookies for a website call", async () => {
    requestHeaders = new Headers();
    await createSupabaseServer();
    expect(options().cookies.getAll()).toHaveLength(1);
    expect(options().global).toBeUndefined();
  });

  it.each([
    ["on", "Bearer aaa.bbb.ccc", { Authorization: "Bearer aaa.bbb.ccc" }],
    ["off", "Bearer aaa.bbb.ccc", {}],
    ["on", "Basic YTpi", {}],
  ])("switch %s, %s: never reads cookies", async (flag, authorization, sent) => {
    vi.stubEnv("APP_API_ENABLED", flag);
    requestHeaders = new Headers({ authorization, cookie: "sb=x" });
    await createSupabaseServer();
    expect(cookies).not.toHaveBeenCalled();
    expect(options().cookies.getAll()).toEqual([]);
    expect(options().global?.headers).toEqual(sent);
  });
});
