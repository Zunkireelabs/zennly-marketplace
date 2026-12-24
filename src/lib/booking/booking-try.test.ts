import { describe, expect, it } from "vitest";
import { createBookingAttempt } from "./booking-attempt";
import { leaveConfirm, matchingTry, saveTry, sendTry, shownForWhom, TRY_TTL_MS, tryChoices } from "./booking-try";

function memory() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}
const blocked = {
  getItem: (): string => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};
function ids() {
  let n = 0;
  return () => `id-${++n}`;
}

const params = { branch: "b1", service: "s1,s2", staff: "p1,any", date: "2027-01-05", time: "11:00" };
const choices = tryChoices("spa", params)!;
const ok = { ok: true, booking: {} };
const no = (errorCode: string) => ({ ok: false, errorCode });
const reply = (r: { ok?: boolean; booking?: unknown; errorCode?: string } | null) => async () => r;

describe("the saved try", () => {
  const saved = (now = 1000) => {
    const s = memory();
    saveTry({ ...choices, requestId: "r1", userId: "u1" }, now, s);
    return s;
  };

  it("is found for the same account and choices, and for a logged-out visitor", () => {
    const s = saved();
    expect(matchingTry(choices, "u1", 2000, s)?.requestId).toBe("r1");
    expect(matchingTry(choices, null, 2000, s)?.requestId).toBe("r1");
  });

  it("is never given to another account", () => {
    expect(matchingTry(choices, "u2", 2000, saved())).toBeNull();
  });

  it.each([{ time: "12:00" }, { date: "2027-01-06" }, { branch: "b2" }, { service: "s2,s1" }, { staff: "any,any" }])(
    "different choices (%j) don't match, and the record stays",
    (change) => {
      const s = saved();
      expect(matchingTry(tryChoices("spa", { ...params, ...change }), "u1", 2000, s)).toBeNull();
      expect(s.data.size).toBe(1);
    }
  );

  it("another studio doesn't match", () => {
    expect(matchingTry(tryChoices("other", params), "u1", 2000, saved())).toBeNull();
  });

  it("'any' and no staff choice are the same", () => {
    expect(tryChoices("spa", { ...params, staff: "any" })).toEqual(tryChoices("spa", { ...params, staff: undefined }));
  });

  it("expires after 24 hours; a record from the future is rejected too", () => {
    expect(matchingTry(choices, "u1", 1000 + TRY_TTL_MS, saved())).not.toBeNull();
    for (const now of [1001 + TRY_TTL_MS, 999]) {
      const s = saved();
      expect(matchingTry(choices, "u1", now, s)).toBeNull();
      expect(s.data.size).toBe(0);
    }
  });

  it.each(["not json", "null", "{}", '{"requestId":"r1"}'])("rejects and removes a malformed record %s", (raw) => {
    const s = memory();
    s.data.set("zennly-booking-try", raw);
    expect(matchingTry(choices, "u1", 2000, s)).toBeNull();
    expect(s.data.size).toBe(0);
  });

  it("holds no contact details, even if handed some", () => {
    const s = memory();
    saveTry({ ...choices, requestId: "r1", userId: "u1", ...{ name: "A", phone: "98", email: "a@b.co", notes: "n" } }, 1000, s);
    expect(Object.keys(JSON.parse([...s.data.values()][0])[0]).sort()).toEqual(
      ["branch", "date", "forOther", "requestId", "savedAt", "services", "slug", "staff", "time", "userId"]
    );
  });
});

describe("one press of Confirm", () => {
  const found = (s: ReturnType<typeof memory>) => matchingTry(choices, "u1", Date.now(), s)?.requestId;

  it("is saved before the request leaves, and kept through retry and gave-up", async () => {
    const s = memory();
    const attempt = createBookingAttempt(ids());
    let during: string | undefined;
    const first = await sendTry(attempt, choices, "u1", async () => ((during = found(s)), null), s);
    expect([during, first.settled.kind, found(s)]).toEqual(["id-1", "retry", "id-1"]);
    const second = await sendTry(attempt, choices, "u1", reply(null), s);
    expect([second.settled.kind, found(s)]).toEqual(["gave-up", "id-1"]);
  });

  it("is forgotten at once on a refusal", async () => {
    const s = memory();
    await sendTry(createBookingAttempt(ids()), choices, "u1", reply(no("ROOM_FULL")), s);
    expect(s.data.size).toBe(0);
  });

  it("booked, then refreshed before the Booked screen: the same id again", async () => {
    const s = memory();
    await sendTry(createBookingAttempt(ids()), choices, "u1", reply(ok), s);
    expect(found(s)).toBe("id-1");
  });

  it("booked, then left Confirm: forgotten, and the next booking gets a new id", async () => {
    const s = memory();
    const attempt = createBookingAttempt(ids());
    await sendTry(attempt, choices, "u1", reply(ok), s);
    leaveConfirm(attempt, s);
    expect([s.data.size, attempt.key()]).toEqual([0, "id-2"]);
  });

  it("unanswered, then left Confirm: kept", async () => {
    const s = memory();
    const attempt = createBookingAttempt(ids());
    await sendTry(attempt, choices, "u1", reply(null), s);
    leaveConfirm(attempt, s);
    expect([found(s), attempt.key()]).toEqual(["id-1", "id-1"]);
  });

  it("after a refresh the saved id is sent again", async () => {
    const s = memory();
    await sendTry(createBookingAttempt(ids()), choices, "u1", reply(null), s);
    const fresh = createBookingAttempt(() => "new-id");
    fresh.resume(found(s)!);
    let sent = "";
    await sendTry(fresh, choices, "u1", async () => ((sent = fresh.key()), ok), s);
    expect(sent).toBe("id-1");
  });

  it("a refusal after silence is checked once more with the same id", async () => {
    const s = memory();
    const attempt = createBookingAttempt(ids());
    attempt.resume("r1");
    const sent: string[] = [];
    const out = await sendTry(attempt, choices, "u1", async () => (sent.push(attempt.key()), no("ROOM_FULL")), s);
    expect([out.settled.kind, sent]).toEqual(["refused", ["r1", "r1"]]);
  });

  it("login expired on a first try: nothing reached bookX, so nothing is kept", async () => {
    const s = memory();
    const attempt = createBookingAttempt(ids());
    const out = await sendTry(attempt, choices, "u1", reply(no("UNAUTHENTICATED")), s);
    expect([out.settled.kind, attempt.locked(), s.data.size, attempt.key()]).toEqual(["login", false, 0, "id-2"]);
  });

  it("login expired after silence: same id, still locked, still saved, never counted", async () => {
    const s = memory();
    const attempt = createBookingAttempt(ids());
    await sendTry(attempt, choices, "u1", reply(null), s);
    for (let i = 0; i < 3; i++) {
      const out = await sendTry(attempt, choices, "u1", reply(no("UNAUTHENTICATED")), s);
      expect([out.settled.kind, attempt.locked(), found(s)]).toEqual(["login", true, "id-1"]);
    }
    expect((await sendTry(attempt, choices, "u1", reply(ok), s)).settled.kind).toBe("booked");
  });

  it("works as before with storage blocked", async () => {
    const attempt = createBookingAttempt(ids());
    expect((await sendTry(attempt, choices, "u1", reply(null), blocked)).settled.kind).toBe("retry");
    expect((await sendTry(attempt, choices, "u1", reply(ok), blocked)).settled.kind).toBe("booked");
    expect(matchingTry(choices, "u1", 2000, blocked)).toBeNull();
  });
});

describe("an unanswered try outlives other sends (QE F1)", () => {
  const other = tryChoices("spa", { ...params, time: "15:00" })!;
  const lost = async () => {
    const s = memory();
    await sendTry(createBookingAttempt(ids()), choices, "u1", reply(null), s);
    return s;
  };

  it.each([["login expired", no("UNAUTHENTICATED")], ["refused", no("ROOM_FULL")], ["booked", ok]])(
    "another time, %s: the first try is still there",
    async (_name, r) => {
      const s = await lost();
      const next = createBookingAttempt(() => "id-9");
      await sendTry(next, other, "u1", reply(r), s);
      leaveConfirm(next, s);
      expect(matchingTry(choices, "u1", Date.now(), s)?.requestId).toBe("id-1");
    }
  );

  it("two accounts, same choices: each keeps its own; logged out sees the newest", () => {
    const s = memory();
    saveTry({ ...choices, requestId: "r1", userId: "u1" }, 1000, s);
    saveTry({ ...choices, requestId: "r2", userId: "u2" }, 1500, s);
    expect(["u1", "u2", null].map((u) => matchingTry(choices, u, 2000, s)?.requestId)).toEqual(["r1", "r2", "r2"]);
  });

  it("a malformed or expired note is dropped without losing the good one", () => {
    const s = memory();
    saveTry({ ...choices, requestId: "r1", userId: "u1" }, TRY_TTL_MS, s);
    const good = JSON.parse([...s.data.values()][0])[0];
    s.data.set("zennly-booking-try", JSON.stringify([null, { requestId: "x" }, { ...good, requestId: "old", savedAt: 0 }, good]));
    expect(matchingTry(choices, "u1", TRY_TTL_MS + 1, s)?.requestId).toBe("r1");
    expect(JSON.parse([...s.data.values()][0])).toEqual([good]);
  });
});

describe("who it was for (QE F2)", () => {
  it("the note says 'someone else', never the name", async () => {
    const s = memory();
    await sendTry(createBookingAttempt(ids()), { ...choices, forOther: true }, "u1", reply(null), s);
    expect(matchingTry(choices, "u1", Date.now(), s)?.forOther).toBe(true);
  });

  it("a picked-up try restores the choice and asks for the guest's name again", () => {
    expect(shownForWhom({ kind: "me" }, true)).toEqual({ kind: "other", name: "" });
    expect(shownForWhom({ kind: "other", name: "Ana" }, true)).toEqual({ kind: "other", name: "Ana" });
    expect(shownForWhom({ kind: "other", name: "Ana" }, false)).toEqual({ kind: "me" });
    expect(shownForWhom({ kind: "other", name: "Ana" }, null)).toEqual({ kind: "other", name: "Ana" });
  });
});

describe("a lock belongs to its choices (QE F3)", () => {
  it("other choices start over, gave-up included, and the old note stays for going back", async () => {
    const s = memory();
    const attempt = createBookingAttempt(ids());
    attempt.choose("A");
    await sendTry(attempt, choices, "u1", reply(null), s);
    await sendTry(attempt, choices, "u1", reply(null), s);
    expect(attempt.choose("A")).toBe(false);
    expect(attempt.choose("B")).toBe(true);
    expect([attempt.locked(), attempt.key(), matchingTry(choices, "u1", Date.now(), s)?.requestId]).toEqual([false, "id-2", "id-1"]);
    expect(attempt.settle(null).kind).toBe("retry");
  });

  it("with no lock there is nothing to drop", () => {
    const attempt = createBookingAttempt(ids());
    attempt.choose("A");
    const first = attempt.key();
    expect(attempt.choose("B")).toBe(false);
    expect(attempt.key()).toBe(first);
  });
});
