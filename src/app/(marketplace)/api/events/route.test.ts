import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const create = vi.fn();
vi.mock("server-only", () => ({}));
vi.mock("@/lib/account/server", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/prisma", () => ({ prisma: { event: { create: (a: unknown) => create(a) } } }));

import { POST } from "./route";

const req = (headers: Record<string, string>) =>
  new NextRequest("http://localhost/api/events", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost", ...headers },
    body: JSON.stringify({ event: "search_run", anonId: "8f9534ea-406d-4c38-9bf4-4e766dbe3830" }),
  });
const app = { authorization: "Bearer aaa.bbb.ccc" };

beforeEach(() => {
  getSessionUser.mockReset().mockResolvedValue(null);
  create.mockReset().mockResolvedValue({});
  vi.stubEnv("APP_API_ENABLED", "on");
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/events", () => {
  it("stores a signed-out website visit as anonymous", async () => {
    expect((await POST(req({ origin: "http://localhost" }))).status).toBe(204);
    expect(create.mock.calls[0][0].data.userId).toBeNull();
  });

  it("refuses an app call with no valid user and writes nothing", async () => {
    expect((await POST(req(app))).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it("stores a signed-in app call under the customer", async () => {
    getSessionUser.mockResolvedValue({ id: "u1" });
    expect((await POST(req(app))).status).toBe(204);
    expect(create.mock.calls[0][0].data.userId).toBe("u1");
  });
});
