import { describe, expect, it } from "vitest";
import { bookingPhoneToE164, phoneForBookingForm } from "./normalize";

describe("bookingPhoneToE164", () => {
  it("a bare Nepali mobile is Nepal's", () => {
    expect(bookingPhoneToE164(" 98000 00000 ")).toEqual({ e164: "+9779800000000", dial: "+977", country: "NP" });
  });
  it("+977 and +91 prefixes are matched by dial code", () => {
    expect(bookingPhoneToE164("+977 9800000000")?.e164).toBe("+9779800000000");
    expect(bookingPhoneToE164("+919876543210")?.country).toBe("IN");
  });
  it("junk, unknown codes and non-Nepali bare numbers return null", () => {
    expect(bookingPhoneToE164("abc")).toBeNull();
    expect(bookingPhoneToE164("+999 123456789")).toBeNull();
    expect(bookingPhoneToE164("12345")).toBeNull();
  });
});

describe("phoneForBookingForm", () => {
  it("drops +977, keeps other countries whole, empty when none", () => {
    expect(phoneForBookingForm("+9779800000000")).toBe("9800000000");
    expect(phoneForBookingForm("+919876543210")).toBe("+919876543210");
    expect(phoneForBookingForm(undefined)).toBe("");
  });
});
