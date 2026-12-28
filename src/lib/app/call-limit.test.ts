import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const reads = vi.hoisted(() => {
  const answer = () => vi.fn(async () => ({ ok: true as const, data: {} }));
  return { home: answer(), search: answer(), studio: answer(), team: answer(), days: answer(), times: answer(), reschedule: answer() };
});
vi.mock("server-only", () => ({}));
vi.mock("./studios", () => ({ appHome: reads.home, appSearch: reads.search, appStudio: reads.studio, appTeam: reads.team }));
vi.mock("@/lib/booking/free-times-server", () => ({ readStripDays: reads.days, readDayTimes: reads.times }));
vi.mock("@/lib/booking/reschedule-times-server", () => ({ readRescheduleDays: reads.reschedule, readRescheduleTimes: reads.reschedule }));
vi.mock("@/lib/account/server", () => ({ getSessionUser: async () => ({ id: "customer" }) }));

import { GET as home } from "@/app/(marketplace)/api/app/v1/home/route";
import { GET as search } from "@/app/(marketplace)/api/app/v1/search/route";
import { GET as studio } from "@/app/(marketplace)/api/app/v1/studios/[slug]/route";
import { GET as team } from "@/app/(marketplace)/api/app/v1/studios/[slug]/team/route";
import { GET as days } from "@/app/(marketplace)/api/app/v1/studios/[slug]/days/route";
import { GET as times } from "@/app/(marketplace)/api/app/v1/studios/[slug]/times/route";
import { GET as moveDays } from "@/app/(marketplace)/api/app/v1/bookings/[number]/days/route";

const from = (forwarded: string | null, query = "") =>
  new NextRequest(`http://t/x${query}`, { headers: forwarded === null ? {} : { "x-forwarded-for": forwarded } });
const slug = { params: Promise.resolve({ slug: "studio" }) };
const six = [
  (ip: string | null) => home(from(ip)),
  (ip: string | null) => search(from(ip)),
  (ip: string | null) => studio(from(ip), slug),
  (ip: string | null) => team(from(ip, "?branch=b&service=s"), slug),
  (ip: string | null) => days(from(ip), slug),
  (ip: string | null) => times(from(ip), slug),
];
/** 300 calls, shared out over the six reads. */
const fill = async (ip: string) => {
  for (let i = 0; i < 300; i++) expect((await six[i % 6](ip)).status).toBe(200);
};
const readCount = () => Object.values(reads).reduce((sum, read) => sum + read.mock.calls.length, 0);

beforeEach(() => {
  vi.stubEnv("APP_API_ENABLED", "on");
  vi.stubEnv("RESCHEDULE_ENABLED", "on");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.clearAllMocks();
});

describe("the call limit on the app's public reads", () => {
  it("refuses all six reads past one shared count, without reading bookX, until the minute has passed", async () => {
    await fill("1.1.1.1");
    vi.clearAllMocks();
    for (const call of six) {
      const res = await call("1.1.1.1");
      expect(res.status).toBe(429);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ ok: false, code: "RATE_LIMITED" });
    }
    expect(readCount()).toBe(0);
    // Another address still gets answers, and so does the signed-in read from the same one.
    expect((await six[0]("2.2.2.2")).status).toBe(200);
    expect((await moveDays(from("1.1.1.1"), { params: Promise.resolve({ number: "1" }) })).status).toBe(200);
    vi.advanceTimersByTime(60_000);
    expect((await six[0]("1.1.1.1")).status).toBe(200);
  });

  it("is still refusing just before the minute is up", async () => {
    await fill("7.7.7.7");
    vi.advanceTimersByTime(59_999);
    expect((await six[0]("7.7.7.7")).status).toBe(429);
  });

  it("counts the last entry, so a made-up first one dodges nothing", async () => {
    await fill("9.9.9.9, 3.3.3.3");
    expect((await six[0]("8.8.8.8, 3.3.3.3")).status).toBe(429);
    expect((await six[0]("3.3.3.3, 4.4.4.4")).status).toBe(200);
  });

  it("answers off before over the limit", async () => {
    await fill("5.5.5.5");
    vi.stubEnv("APP_API_ENABLED", "");
    for (const call of six) expect(await (await call("5.5.5.5")).json()).toEqual({ ok: false, code: "APP_API_OFF" });
  });

  it("lets a call with no address through and logs it", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 301; i++) expect((await six[0](null)).status).toBe(200);
    expect(warn).toHaveBeenCalledWith("[app-api] no caller address, call not limited");
  });
});
