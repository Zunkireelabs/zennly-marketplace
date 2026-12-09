/**
 * Input normalization and validation for identifiers. Lives in the auth layer so components never
 * format or trust raw input. Returns null when the input is not acceptable.
 */

import { COUNTRIES, DEFAULT_COUNTRY, countryByCode, countryForDigits, type Country } from "./countries";

export { COUNTRIES, DEFAULT_COUNTRY, countryByCode };
export type { Country };

const E164 = /^\+[1-9]\d{6,14}$/;
// Nepal mobile numbers: 10 digits starting 96, 97 or 98.
const NEPAL_MOBILE = /^9[6-8]\d{8}$/;
const DIAL_CODES = new Set(COUNTRIES.map((c) => c.dial));

/** Sign-in phone: strict (Nepal must be a mobile, every leading 0 dropped), since a code is sent to it. */
export function normalizePhone(dialCode: string, national: string): string | null {
  if (!DIAL_CODES.has(dialCode)) return null;
  if (national.length > 32) return null;
  // Only digits, spaces and common separators are allowed; anything else is rejected, not stripped.
  if (!/^[\d\s().-]*$/.test(national)) return null;
  const digits = national.replace(/\D/g, "").replace(/^0+/, "");
  if (dialCode === "+977" && !NEPAL_MOBILE.test(digits)) return null;
  const e164 = `${dialCode}${digits}`;
  return E164.test(e164) ? e164 : null;
}

export type BuiltPhone = { ok: true; e164: string; country: Country } | { ok: false; reason: "letters" | "invalid" };

export const PHONE_ERROR: Record<"letters" | "invalid", string> = {
  letters: "Enter the phone number only: no letters or extension.",
  invalid: "Enter a valid phone number.",
};

const MIN_NATIONAL_DIGITS = 6;

/**
 * The one place a customer-typed phone becomes the E.164 number sent to bookX and saved to the
 * profile. `country` is the picker's choice; a pasted "+…" number is honoured and matched to its own
 * country instead (the picker's choice wins only between countries sharing a dial code, e.g. US/CA).
 *
 * The studio's engine matches existing customers on the digits of this number, so the rules keep the
 * digits exactly as they are stored there today:
 *  - Nepal: digits as typed, INCLUDING a landline's trunk 0 ("+9770142…" rows exist); only a mobile
 *    typed as 0 + 10 digits ("09812345678") loses its 0.
 *  - everywhere else: leading trunk zeros are dropped ("07911…" → +44 7911…), so the saved number
 *    splits and rebuilds to itself (splitPhone → buildPhone is the identity on anything accepted).
 * Letters, extensions ("ext 4", "x12") and any other symbol are rejected, never stripped.
 */
export function buildPhone(country: Country, input: string): BuiltPhone {
  const raw = input.trim();
  if (/[^\d\s().+-]/.test(raw)) return { ok: false, reason: "letters" };
  if (!raw || raw.lastIndexOf("+") > 0) return { ok: false, reason: "invalid" };
  const digits = raw.replace(/\D/g, "");
  let chosen = country;
  let national = digits;
  if (raw.startsWith("+")) {
    const match = countryForDigits(digits, country);
    if (!match) return { ok: false, reason: "invalid" };
    chosen = match;
    national = digits.slice(match.dial.length - 1);
  }
  if (chosen.dial === "+977") {
    if (/^09\d{9}$/.test(national)) national = national.slice(1);
    if (national.length > 11) return { ok: false, reason: "invalid" };
  } else {
    // All leading zeros, not one: the saved number must split and rebuild to itself on the next booking.
    national = national.replace(/^0+/, "");
  }
  if (national.length < MIN_NATIONAL_DIGITS) return { ok: false, reason: "invalid" };
  const e164 = `${chosen.dial}${national}`;
  return E164.test(e164) ? { ok: true, e164, country: chosen } : { ok: false, reason: "invalid" };
}

/**
 * A saved E.164 phone split back into the picker's country and the national part typed in the box.
 * The saved country is trusted when the number starts with its dial code; otherwise the number's own
 * country is looked up; with no phone, the saved country (or Nepal) is just the picker's default.
 */
export function splitPhone(e164: string | null | undefined, savedCountry: string | null | undefined): { country: Country; national: string } {
  const saved = countryByCode(savedCountry);
  if (!e164) return { country: saved ?? DEFAULT_COUNTRY, national: "" };
  const digits = e164.replace(/\D/g, "");
  const country = saved && digits.startsWith(saved.dial.slice(1)) ? saved : countryForDigits(digits, saved);
  if (!country) return { country: saved ?? DEFAULT_COUNTRY, national: "" };
  return { country, national: digits.slice(country.dial.length - 1) };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(input: string): string | null {
  if (input.length > 254) return null;
  const email = input.trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return null;
  // Reject control characters and a second "@" (header/log injection, ambiguous parsing).
  if (/[\u0000-\u001f\u007f]/.test(email) || email.split("@").length !== 2) return null;
  return email;
}

export function normalizeCode(input: string): string | null {
  const code = input.replace(/\s/g, "");
  return /^\d{6}$/.test(code) ? code : null;
}

/** Names typed into forms: trimmed, control characters removed, 2 to 80 characters. */
export function normalizeName(input: string): string | null {
  const name = input.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return name.length >= 2 && name.length <= 80 ? name : null;
}

/** Masks an identifier for display, e.g. "+977 98••••••12" or "a•••@gmail.com". */
export function maskTarget(kind: "phone" | "email", value: string): string {
  if (kind === "phone") return `${value.slice(0, 4)}••••${value.slice(-2)}`;
  const [local, domain] = value.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}
