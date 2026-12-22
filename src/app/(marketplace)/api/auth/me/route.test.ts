import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getUser = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServer: async () => ({ auth: { getUser } }) }));
vi.mock("@/lib/account/server", () => ({ getAuthUser: async (u: { email: string }) => ({ email: u.email }) }));

import { GET } from "./route";

const req = (headers: Record<string, string> = {}) => new NextRequest("http://localhost/api/auth/me", { headers });
const app = { authorization: "Bearer aaa.bbb.ccc" };

beforeEach(() => getUser.mockReset().mockResolvedValue({ data: { user: null } }));

describe("GET /api/auth/me", () => {
  it("answers null to a signed-out website", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: null });
  });

  it("answers 401 to an app call with no valid user", async () => {
    expect((await GET(req(app))).status).toBe(401);
  });

  it("answers the user to an app call with one", async () => {
    getUser.mockResolvedValue({ data: { user: { email: "a@example.com" } } });
    expect(await (await GET(req(app))).json()).toEqual({ ok: true, data: { email: "a@example.com" } });
  });
});
