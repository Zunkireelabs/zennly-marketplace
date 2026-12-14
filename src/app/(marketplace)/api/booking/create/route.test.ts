import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSessionUser = vi.fn();
const providerFind = vi.fn();
const profileFind = vi.fn();
const profileUpdateMany = vi.fn();
let sameOrigin = true;

vi.mock("@/lib/account/server", () => ({ getSessionUser: () => getSessionUser() }));
vi.mock("@/lib/supabase/api", () => ({ isSameOriginJson: () => sameOrigin, noStore: { "Cache-Control": "no-store" } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    provider: { findUnique: (...a: unknown[]) => providerFind(...a) },
    profile: { findUnique: (...a: unknown[]) => profileFind(...a), updateMany: (...a: unknown[]) => profileUpdateMany(...a) },
  },
}));

const studioStatus = vi.fn();
vi.mock("@/lib/booking/studio-status", () => ({ getStudioStatus: (...a: unknown[]) => studioStatus(...a) }));

const firstBooking = vi.fn();
vi.mock("@/lib/referral/service", () => ({ markFirstBooking: (...a: unknown[]) => firstBooking(...a) }));

const sendConfirmation = vi.fn();
vi.mock("@/lib/booking/confirmation-email", () => ({ sendBookingConfirmation: (...a: unknown[]) => sendConfirmation(...a) }));

import { POST } from "./route";

const REQUEST_ID = "7d9f1f0e-2b57-4a39-9c1a-0d0f6f0f8f11";
const goodBody = {
  providerSlug: "nuad-thai-spa",
  branchId: "11111111-1111-4111-8111-111111111111",
  serviceId: "22222222-2222-4222-8222-222222222222",
  date: "2026-11-24",
  startTime: "10:00:00",
  customerName: "Asha Rai",
  customerPhone: "9800000000",
  specialRequests: null,
  clientRequestId: REQUEST_ID,
};

function req(body: unknown, raw?: string): NextRequest {
  return new Request("http://localhost/api/booking/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw ?? JSON.stringify(body),
  }) as unknown as NextRequest;
}

const fetchMock = vi.fn();

beforeEach(() => {
  sameOrigin = true;
  getSessionUser.mockReset().mockResolvedValue({ id: "user-1", email: "session@example.com" });
  studioStatus.mockReset().mockResolvedValue({ status: "live", phone: null });
  providerFind.mockReset().mockResolvedValue({ engineProviderId: "nuad-thai-spa", name: "Nuad Thai Spa" });
  profileFind.mockReset().mockResolvedValue({ gender: "female", firstName: "Asha" });
  profileUpdateMany.mockReset().mockResolvedValue({ count: 1 });
  sendConfirmation.mockReset().mockResolvedValue(undefined);
  firstBooking.mockReset().mockResolvedValue(undefined);
  fetchMock.mockReset().mockResolvedValue(
    new Response(JSON.stringify({ success: true, booking: { id: "b1", booking_number: "BK-100", final_amount: 2500 } }), { status: 200 })
  );
  vi.stubGlobal("fetch", fetchMock);
  process.env.BOOK_SPA_FUNCTIONS_URL = "https://engine.example.test/functions/v1";
  process.env.BOOK_SPA_MARKETPLACE_SECRET = "test-secret-value";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.BOOK_SPA_FUNCTIONS_URL;
  delete process.env.BOOK_SPA_MARKETPLACE_SECRET;
});

const sentToBookx = () => JSON.parse(fetchMock.mock.calls[0][1].body as string);

describe("bookX ids that are not RFC v1-v5 uuids are accepted", () => {
  it("nil-style branch and service ids pass validation", async () => {
    const res = await POST(
      req({ ...goodBody, branchId: "b0000000-0000-0000-0000-000000000001", serviceId: "00000000-0000-0000-0000-000000000001" })
    );
    expect(res.status).not.toBe(400);
    expect(sentToBookx().branchId ?? sentToBookx().branch_id ?? JSON.stringify(sentToBookx())).toContain("b0000000-0000-0000-0000-000000000001");
  });
});

describe("identity: the customer's email comes from the session, never the body", () => {
  it("sends the session email even when the body tries to supply another", async () => {
    await POST(req({ ...goodBody, email: "attacker@example.com", customerEmail: "attacker@example.com", customer: { email: "attacker@example.com" } }));
    const sent = sentToBookx();
    expect(sent.customer.email).toBe("session@example.com");
    expect(JSON.stringify(sent)).not.toContain("attacker@example.com");
  });

  it("sends the signed-in user's own gender from their profile, not from the body", async () => {
    await POST(req({ ...goodBody, gender: "male" }));
    expect(sentToBookx().customer.gender).toBe("female");
  });

  it("no session → 401 and nothing is sent to bookX", async () => {
    getSessionUser.mockResolvedValue(null);
    const res = await POST(req(goodBody));
    expect(res.status).toBe(401);
    expect((await res.json()).errorCode).toBe("UNAUTHENTICATED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a cross-origin request → 403 and nothing is sent", async () => {
    sameOrigin = false;
    expect((await POST(req(goodBody))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("a missing or invalid body gives a plain error and sends nothing", () => {
  const cases: [string, unknown, string?][] = [
    ["not JSON", undefined, "{not json"],
    ["empty object", {}],
    ["no phone", { ...goodBody, customerPhone: undefined }],
    ["empty name", { ...goodBody, customerName: "" }],
    ["branch id not a uuid", { ...goodBody, branchId: "nope" }],
    ["service id not a uuid", { ...goodBody, serviceId: "nope" }],
    ["bad date", { ...goodBody, date: "24/11/2026" }],
    ["bad time", { ...goodBody, startTime: "10am" }],
    ["service id junk", { ...goodBody, serviceId: "not-an-id-at-all-but-36-chars-long!!" }],
    ["request id not a uuid", { ...goodBody, clientRequestId: "abc" }],
    ["no request id", { ...goodBody, clientRequestId: undefined }],
  ];
  it.each(cases)("%s → 400 INVALID_REQUEST", async (_name, body, raw) => {
    const res = await POST(req(body, raw));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.errorCode).toBe("INVALID_REQUEST");
    expect(json.message).toMatch(/missing or invalid/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("what is sent to bookX", () => {
  it("forwards the client's request id as the idempotency key, identically on a retry", async () => {
    await POST(req(goodBody));
    await POST(req(goodBody));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [a, b] = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body as string));
    expect(a.idempotency_key).toBe(REQUEST_ID);
    expect(b.idempotency_key).toBe(REQUEST_ID);
  });

  it("targets the marketplace-create-booking function with the org, branch, service and time", async () => {
    await POST(req(goodBody));
    expect(fetchMock.mock.calls[0][0]).toBe("https://engine.example.test/functions/v1/marketplace-create-booking");
    const sent = sentToBookx();
    expect(sent).toMatchObject({
      org_slug: "nuad-thai-spa",
      branch_id: goodBody.branchId,
      service_id: goodBody.serviceId,
      date: "2026-11-24",
      start_time: "10:00:00",
      gender_preference: null,
      therapist_ids: null,
    });
    expect(sent.customer).toMatchObject({ full_name: "Asha Rai", phone: "+9779800000000" });
  });

  it("sends the chosen professional as therapist_ids, one id only; none or 'any' sends null", async () => {
    const staff = "33333333-3333-4333-8333-333333333333";
    await POST(req({ ...goodBody, therapistIds: [staff] }));
    expect(sentToBookx().therapist_ids).toEqual([staff]);
    fetchMock.mockClear();
    await POST(req({ ...goodBody, therapistIds: null }));
    expect(sentToBookx().therapist_ids).toBeNull();
    fetchMock.mockClear();
    const many = await POST(req({ ...goodBody, therapistIds: [staff, staff] }));
    expect(many.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    const bad = await POST(req({ ...goodBody, therapistIds: ["any"] }));
    expect(bad.status).toBe(400);
  });

  it("the shared secret goes only in the Authorization header, never in the body or the response", async () => {
    const res = await POST(req(goodBody));
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer test-secret-value");
    expect(fetchMock.mock.calls[0][1].body).not.toContain("test-secret-value");
    expect(JSON.stringify(await res.json())).not.toContain("test-secret-value");
  });

  it("an unconnected studio is refused before anything is sent", async () => {
    providerFind.mockResolvedValue({ engineProviderId: null });
    const json = await (await POST(req(goodBody))).json();
    expect(json).toMatchObject({ ok: false, errorCode: "ORG_NOT_ENABLED" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["not_live", "BOOKING_NOT_LIVE"],
    ["not_found", "BOOKING_NOT_LIVE"],
    ["error", "BOOKING_UNAVAILABLE"],
  ])("a studio that is %s is refused with %s and nothing is sent to bookX", async (status, code) => {
    studioStatus.mockResolvedValue({ status, phone: null });
    const json = await (await POST(req(goodBody))).json();
    expect(json).toMatchObject({ ok: false, errorCode: code });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a live studio is asked about by its org slug and the booking goes through", async () => {
    const json = await (await POST(req(goodBody))).json();
    expect(studioStatus).toHaveBeenCalledWith("nuad-thai-spa");
    expect(json.ok).toBe(true);
  });

  it("missing server config → 503 SERVER_MISCONFIGURED and nothing is sent", async () => {
    delete process.env.BOOK_SPA_MARKETPLACE_SECRET;
    const res = await POST(req(goodBody));
    expect(res.status).toBe(503);
    expect((await res.json()).errorCode).toBe("SERVER_MISCONFIGURED");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("what comes back", () => {
  it("success passes the booking through", async () => {
    const json = await (await POST(req(goodBody))).json();
    expect(json).toEqual({ ok: true, booking: { id: "b1", booking_number: "BK-100", final_amount: 2500 } });
  });

  it("a bookX refusal comes back as ok:false with its code", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false, error_code: "BRANCH_CLOSED", message: "closed" }), { status: 200 }));
    expect(await (await POST(req(goodBody))).json()).toMatchObject({ ok: false, errorCode: "BRANCH_CLOSED" });
  });

  it("an unparseable reply → UNEXPECTED_ERROR (outcome unknown)", async () => {
    fetchMock.mockResolvedValue(new Response("<html>bad gateway</html>", { status: 502 }));
    expect(await (await POST(req(goodBody))).json()).toMatchObject({ ok: false, errorCode: "UNEXPECTED_ERROR" });
  });

  it("a network failure → UNREACHABLE (outcome unknown)", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    expect(await (await POST(req(goodBody))).json()).toMatchObject({ ok: false, errorCode: "UNREACHABLE" });
  });
});

describe("ZMKT-66 confirmation email", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("a successful booking sends the email with session email, profile first name, studio and branch", async () => {
    await POST(req(goodBody));
    await flush();
    expect(sendConfirmation).toHaveBeenCalledTimes(1);
    expect(sendConfirmation.mock.calls[0][0]).toMatchObject({
      to: "session@example.com",
      profileFirstName: "Asha",
      studioName: "Nuad Thai Spa",
      branchId: goodBody.branchId,
      clientRequestId: REQUEST_ID,
      booking: { booking_number: "BK-100" },
    });
  });

  it("the email failing (rejecting) does not change the response", async () => {
    sendConfirmation.mockRejectedValue(new Error("resend down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(goodBody));
    await flush();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, booking: { id: "b1", booking_number: "BK-100", final_amount: 2500 } });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("the email throwing synchronously does not change the response", async () => {
    sendConfirmation.mockImplementation(() => {
      throw new Error("boom");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(goodBody));
    await flush();
    expect((await res.json()).ok).toBe(true);
    err.mockRestore();
  });

  it("a refused booking sends no email", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false, error_code: "SLOT_TAKEN" }), { status: 200 }));
    await POST(req(goodBody));
    await flush();
    expect(sendConfirmation).not.toHaveBeenCalled();
  });
});

describe("ZMKT-73 the booking phone is remembered on the profile", () => {
  it("a successful booking saves the typed phone as E.164 with its country, never touching phoneVerifiedAt", async () => {
    await POST(req(goodBody));
    expect(profileUpdateMany).toHaveBeenCalledTimes(1);
    expect(profileUpdateMany).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { phone: "+9779800000000", country: "NP" } });
  });

  it("a +country number is matched to its dial code", async () => {
    await POST(req({ ...goodBody, customerPhone: "+91 98765 43210" }));
    expect(profileUpdateMany.mock.calls[0][0].data).toEqual({ phone: "+919876543210", country: "IN" });
  });

  it("the studio receives the E.164 number (a Nepal mobile)", async () => {
    await POST(req(goodBody));
    expect(sentToBookx().customer.phone).toBe("+9779800000000");
  });

  it("the studio receives the E.164 number for the picked country, and the profile gets the same value + country", async () => {
    await POST(req({ ...goodBody, customerPhone: "07911 123456", customerCountry: "GB" }));
    expect(sentToBookx().customer.phone).toBe("+447911123456");
    expect(profileUpdateMany).toHaveBeenCalledWith({ where: { id: "user-1" }, data: { phone: "+447911123456", country: "GB" } });
  });

  it("+1 keeps the customer's own US or CA", async () => {
    await POST(req({ ...goodBody, customerPhone: "416 555 2671", customerCountry: "CA" }));
    expect(profileUpdateMany.mock.calls[0][0].data).toEqual({ phone: "+14165552671", country: "CA" });
  });

  it("a Nepal landline keeps its 0, so it still matches the studio's existing customer", async () => {
    await POST(req({ ...goodBody, customerPhone: "01 4412345", customerCountry: "NP" }));
    expect(sentToBookx().customer.phone).toBe("+977014412345");
  });

  it("an extension is refused before anything is sent to the studio or saved", async () => {
    const res = await POST(req({ ...goodBody, customerPhone: "9800000000 ext 4" }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, errorCode: "INVALID_PHONE" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it("an unknown country code is an invalid request", async () => {
    const res = await POST(req({ ...goodBody, customerCountry: "ZZ" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("an unreadable profile skips the save (the booking still succeeds)", async () => {
    profileFind.mockRejectedValue(new Error("db down"));
    const res = await POST(req(goodBody));
    expect((await res.json()).ok).toBe(true);
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it("a phone that cannot be built is refused, not sent", async () => {
    const res = await POST(req({ ...goodBody, customerPhone: "12345" }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it("a refused booking saves nothing", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ success: false, error_code: "SLOT_TAKEN" }), { status: 200 }));
    await POST(req(goodBody));
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it("an unreachable studio saves nothing", async () => {
    fetchMock.mockRejectedValue(new Error("network"));
    await POST(req(goodBody));
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it("a booking for someone else saves nothing", async () => {
    const res = await POST(req({ ...goodBody, forSomeoneElse: true }));
    expect((await res.json()).ok).toBe(true);
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it("the profile write rejecting does not change the response", async () => {
    profileUpdateMany.mockRejectedValue(new Error("db down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(goodBody));
    expect(await res.json()).toEqual({ ok: true, booking: { id: "b1", booking_number: "BK-100", final_amount: 2500 } });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("the profile write throwing synchronously does not change the response", async () => {
    profileUpdateMany.mockImplementation(() => {
      throw new Error("boom");
    });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(req(goodBody));
    expect((await res.json()).ok).toBe(true);
    err.mockRestore();
  });
});

describe("ZMKT-87 several services are one visit", () => {
  const PERSON = "33333333-3333-4333-8333-333333333333";
  const A = goodBody.serviceId;
  const B = "44444444-4444-4444-8444-444444444444";
  const noService = Object.fromEntries(Object.entries(goodBody).filter(([k]) => k !== "serviceId"));
  const visitBody = { ...noService, rows: [{ serviceId: A, therapistId: PERSON }, { serviceId: B, therapistId: null }] };
  const rows = [
    { row_index: 0, booking_number: "BK-1", service_name_snapshot: "Manicure", therapist_id: PERSON },
    { row_index: 1, booking_number: "BK-2", service_name_snapshot: "Threading", therapist_id: null },
  ];
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const booked = () => reply({ success: true, visit_id: "v1", total: 1350, status: "Pending", rows });
  const deadlock = () => reply({ success: false, error_code: "RETRY" }, 503);

  beforeEach(() => fetchMock.mockReset().mockImplementation(async () => booked()));

  it("B1: posts every row in pick order to marketplace-create-visit with the request id as the key", async () => {
    await POST(req(visitBody));
    expect(fetchMock.mock.calls[0][0]).toBe("https://engine.example.test/functions/v1/marketplace-create-visit");
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe("Bearer test-secret-value");
    expect(sentToBookx()).toEqual({
      org_slug: "nuad-thai-spa",
      branch_id: goodBody.branchId,
      date: goodBody.date,
      start_time: goodBody.startTime,
      rows: [{ service_id: A, therapist_id: PERSON }, { service_id: B, therapist_id: null }],
      customer: { full_name: "Asha Rai", email: "session@example.com", phone: "+9779800000000", gender: "female" },
      special_requests: null,
      gender_preference: null,
      idempotency_key: REQUEST_ID,
    });
  });

  it("B1: one row is today's create-booking call, byte for byte", async () => {
    await POST(req({ ...goodBody, therapistIds: [PERSON] }));
    await POST(req({ ...noService, rows: [{ serviceId: A, therapistId: PERSON }] }));
    const [today, oneRow] = fetchMock.mock.calls;
    expect(oneRow[0]).toBe(today[0]);
    expect(oneRow[1].body).toBe(today[1].body);
    expect(today[0]).toContain("/marketplace-create-booking");
  });

  it.each([
    ["no service and no rows", noService],
    ["empty rows", { ...noService, rows: [] }],
    ["11 rows", { ...noService, rows: Array.from({ length: 11 }, () => ({ serviceId: A, therapistId: null })) }],
    ["a bad service id", { ...noService, rows: [{ serviceId: "x", therapistId: null }, { serviceId: B, therapistId: null }] }],
    ["a bad person id", { ...noService, rows: [{ serviceId: A, therapistId: "any" }, { serviceId: B, therapistId: null }] }],
    ["a row with no therapistId", { ...noService, rows: [{ serviceId: A }, { serviceId: B, therapistId: null }] }],
  ])("%s → 400 and nothing is sent", async (_name, body) => {
    expect((await POST(req(body))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("B7/B10: replies with the visit, and sends one email with its rows", async () => {
    const json = await (await POST(req(visitBody))).json();
    expect(json).toEqual({ ok: true, booking: { visit_id: "v1", total: 1350, rows } });
    await new Promise((r) => setTimeout(r, 0));
    expect(sendConfirmation).toHaveBeenCalledTimes(1);
    expect(sendConfirmation.mock.calls[0][0]).toMatchObject({ orgSlug: "nuad-thai-spa", clientRequestId: REQUEST_ID, booking: { total: 1350, rows } });
  });

  it("B6: a refusal keeps its code and row, books nothing extra and sends no email", async () => {
    fetchMock.mockImplementation(async () => reply({ success: false, error_code: "ANY_CAPACITY_FULL", row_index: 1 }));
    expect(await (await POST(req(visitBody))).json()).toMatchObject({ ok: false, errorCode: "ANY_CAPACITY_FULL", rowIndex: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sendConfirmation).not.toHaveBeenCalled();
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it("RETRY is tried once more with the same key, and can then succeed", async () => {
    fetchMock.mockImplementationOnce(async () => deadlock());
    expect((await (await POST(req(visitBody))).json()).ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].body).toBe(fetchMock.mock.calls[0][1].body);
  });

  it("RETRY twice stops there and says RETRY", async () => {
    fetchMock.mockImplementation(async () => deadlock());
    expect(await (await POST(req(visitBody))).json()).toMatchObject({ ok: false, errorCode: "RETRY" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("waits about 300 ms before the second try", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    fetchMock.mockImplementationOnce(async () => deadlock());
    const done = POST(req(visitBody));
    await vi.advanceTimersByTimeAsync(299);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await (await done).json()).ok).toBe(true);
    vi.useRealTimers();
  });

  it("both tries share one 10 s budget: a hanging second try ends as outcome unknown", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    fetchMock
      .mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(deadlock()), 9000)))
      .mockImplementationOnce((_url: string, init: RequestInit) => new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))));
    let json: unknown;
    const done = POST(req(visitBody)).then(async (r) => (json = await r.json()));
    await vi.advanceTimersByTimeAsync(9999);
    expect(json).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(json).toMatchObject({ ok: false, errorCode: "UNREACHABLE" });
    vi.useRealTimers();
  });

  it("a single booking never retries", async () => {
    fetchMock.mockImplementation(async () => deadlock());
    await POST(req(goodBody));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // ZMKT-93 (B13): a visit's status is top-level, not under booking.
  const replayed = (status?: string) =>
    fetchMock.mockImplementation(async () => reply({ success: true, visit_id: "v1", total: 1350, status, rows }));
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it.each(["Cancelled", "No Show"])("B13: a replayed %s visit is not booked: no email, referral or phone save", async (status) => {
    replayed(status);
    const json = await (await POST(req(visitBody))).json();
    await flush();
    expect(json).toEqual({ ok: false, errorCode: "BOOKING_CANCELLED", message: "This booking was cancelled by the studio. Please book again." });
    expect(sendConfirmation).not.toHaveBeenCalled();
    expect(firstBooking).not.toHaveBeenCalled();
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it.each(["Pending", "Confirmed", undefined])("B13: a visit with status %s is booked", async (status) => {
    replayed(status);
    expect((await (await POST(req(visitBody))).json()).ok).toBe(true);
    await flush();
    expect(sendConfirmation).toHaveBeenCalledTimes(1);
    expect(firstBooking).toHaveBeenCalledTimes(1);
    expect(profileUpdateMany).toHaveBeenCalledTimes(1);
  });
});

describe("ZMKT-93 a replayed booking the studio has since cancelled", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const reply = (status?: string) =>
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: true, booking: { id: "b1", booking_number: "BK-100", status } }), { status: 200 })
    );

  it.each(["Cancelled", "No Show"])("%s is not booked: no booking returned, no email, referral or phone save", async (status) => {
    reply(status);
    const json = await (await POST(req(goodBody))).json();
    await flush();
    expect(json).toEqual({ ok: false, errorCode: "BOOKING_CANCELLED", message: "This booking was cancelled by the studio. Please book again." });
    expect(sendConfirmation).not.toHaveBeenCalled();
    expect(firstBooking).not.toHaveBeenCalled();
    expect(profileUpdateMany).not.toHaveBeenCalled();
  });

  it.each(["Pending", "Confirmed", undefined])("status %s is booked", async (status) => {
    reply(status);
    const json = await (await POST(req(goodBody))).json();
    await flush();
    expect(json.ok).toBe(true);
    expect(sendConfirmation).toHaveBeenCalledTimes(1);
    expect(firstBooking).toHaveBeenCalledTimes(1);
    expect(profileUpdateMany).toHaveBeenCalledTimes(1);
  });
});
