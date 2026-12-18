import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sendBookingReschedule } from "./reschedule-email";

const resend = vi.fn();
let n = 0;

const input = (onceKey: string) => ({
  to: "customer@example.com",
  onceKey,
  studioName: "Sami's",
  was: { starts: ["2026-12-20T10:00"], number: "BK-1", price: 900 },
  moved: {
    bookingNumber: "BK-2",
    previousBookingNumber: "BK-1",
    start: "2026-12-22T10:30:00+05:45",
    end: "2026-12-22T11:30:00+05:45",
    professional: { id: null, name: "Asha" },
    services: [{ name: "Haircut", start: "2026-12-22T10:30:00+05:45", professional: "Asha" }],
    price: { old: 900, new: 900, changed: false },
    movesLeft: 1,
    replayed: false,
  },
});
const ok = () => new Response("{}", { status: 200 });
const fail = () => new Response("down", { status: 500 });
const succeeded = async () => (await Promise.all(resend.mock.results.map((r) => r.value))).filter((r: Response) => r.ok).length;

beforeEach(() => {
  n++;
  resend.mockReset().mockImplementation(async () => ok());
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => resend(init));
  vi.stubEnv("RESEND_API_KEY", "k");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the reschedule email's once-key is marked only after the send worked", () => {
  it("a send that fails, then the same move again: exactly one successful send", async () => {
    resend.mockImplementationOnce(async () => fail());
    const args = input(`once-fail-${n}`);
    await expect(sendBookingReschedule(args)).rejects.toThrow(/resend 500/);
    await sendBookingReschedule(args);
    expect(resend).toHaveBeenCalledTimes(2);
    expect(await succeeded()).toBe(1);
  });

  it("two successes: one send", async () => {
    const args = input(`once-ok-${n}`);
    await sendBookingReschedule(args);
    await sendBookingReschedule(args);
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("two concurrent calls with the same move while the send is pending: one send", async () => {
    let open!: (r: Response) => void;
    resend.mockReset().mockReturnValue(new Promise<Response>((res) => (open = res)));
    const args = input(`once-race-${n}`);
    const both = Promise.all([sendBookingReschedule(args), sendBookingReschedule(args)]);
    await new Promise((r) => setTimeout(r, 0));
    open(ok());
    await both;
    expect(resend).toHaveBeenCalledTimes(1);
  });

  it("a different move is not held back by another's key", async () => {
    await sendBookingReschedule(input(`once-a-${n}`));
    await sendBookingReschedule(input(`once-b-${n}`));
    expect(resend).toHaveBeenCalledTimes(2);
  });
});
