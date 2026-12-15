import { describe, expect, it } from "vitest";
import { isBookingStep } from "./analytics-consent";

describe("isBookingStep", () => {
  it("is true for the booking start and every step under it", () => {
    for (const step of ["", "/services", "/professional", "/time", "/confirm", "/done"]) {
      expect(isBookingStep(`/providers/nuad-thai-spa/book${step}`)).toBe(true);
    }
  });
  it("is false for the studio page and other pages", () => {
    for (const path of ["/", "/privacy", "/providers/nuad-thai-spa", "/providers/nuad-thai-spa/bookmarks", "/providers", null]) {
      expect(isBookingStep(path)).toBe(false);
    }
  });
});
