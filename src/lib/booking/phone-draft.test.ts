import { describe, expect, it } from "vitest";
import { editPhoneDraft } from "./phone-draft";

const seen = { phone: "9812345678", country: "NP" };

describe("editPhoneDraft", () => {
  it("typing a number pins the country that was showing", () => {
    expect(editPhoneDraft({}, seen, { phone: "9800000000" })).toEqual({ phone: "9800000000", country: "NP" });
  });
  it("picking a country pins the number that was showing", () => {
    expect(editPhoneDraft({}, seen, { country: "IN" })).toEqual({ phone: "9812345678", country: "IN" });
  });
  it("keeps what the customer already chose, even if the form now shows something else", () => {
    const draft = { phone: "5000 1234", country: "KW" };
    expect(editPhoneDraft(draft, { phone: "x", country: "NP" }, { phone: "5000 12345" })).toEqual({ phone: "5000 12345", country: "KW" });
  });
  it("passes other draft fields through", () => {
    expect(editPhoneDraft({ notes: "hi" } as { notes: string; phone?: string }, seen, { phone: "1" })).toMatchObject({ notes: "hi" });
  });
});
