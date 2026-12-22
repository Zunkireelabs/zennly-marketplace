import type { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { isSameOrigin, isSameOriginJson } from "./api";
import { appApiOn, appAuth } from "./app-call";

function req(headers: Record<string, string>): NextRequest {
  const r = new Request("http://localhost/api/saved", { method: "POST", headers: { host: "localhost", ...headers } });
  return Object.assign(r, { nextUrl: new URL(r.url) }) as unknown as NextRequest;
}

afterEach(() => vi.unstubAllEnvs());

describe("appApiOn", () => {
  it.each([["on", true], ["off", false], ["ON", false], ["true", false], ["", false], [undefined, false]])("%s", (value, on) => {
    vi.stubEnv("APP_API_ENABLED", value);
    expect(appApiOn()).toBe(on);
  });
});

describe("appAuth", () => {
  it("is none without the header", () => expect(appAuth(new Headers())).toEqual({ kind: "none" }));

  it.each(["Bearer aaa.bbb.ccc", "bearer aaa.bbb.ccc"])("reads %s", (value) => {
    expect(appAuth(new Headers({ authorization: value }))).toEqual({ kind: "bearer", token: "aaa.bbb.ccc" });
  });

  it.each(["", "Bearer", "Bearer ", "Basic YTpi", "Bearer a b", "Token aaa.bbb.ccc", "Bearer a,b"])("is bad: '%s'", (value) => {
    expect(appAuth(new Headers({ authorization: value }))).toEqual({ kind: "bad" });
  });
});

describe("isSameOrigin for an app call", () => {
  const app = { authorization: "Bearer aaa.bbb.ccc" };

  it("passes with no Origin or our own, when on", () => {
    vi.stubEnv("APP_API_ENABLED", "on");
    expect(isSameOrigin(req(app))).toBe(true);
    expect(isSameOrigin(req({ ...app, origin: "http://localhost" }))).toBe(true);
    expect(isSameOrigin(req({ ...app, origin: "https://elsewhere.example" }))).toBe(false);
  });

  it("fails when off, even from our own Origin", () => {
    vi.stubEnv("APP_API_ENABLED", "");
    expect(isSameOrigin(req({ ...app, origin: "http://localhost" }))).toBe(false);
  });

  it("still requires JSON where the route does", () => {
    vi.stubEnv("APP_API_ENABLED", "on");
    expect(isSameOriginJson(req(app))).toBe(false);
    expect(isSameOriginJson(req({ ...app, "content-type": "application/json" }))).toBe(true);
  });

  it("leaves a website call as it was: no Origin is refused", () => {
    vi.stubEnv("APP_API_ENABLED", "on");
    expect(isSameOrigin(req({}))).toBe(false);
    expect(isSameOrigin(req({ origin: "http://localhost" }))).toBe(true);
  });
});
