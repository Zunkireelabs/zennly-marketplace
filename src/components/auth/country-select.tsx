"use client";

import { COUNTRIES, countryByCode, DEFAULT_COUNTRY } from "@/lib/auth/normalize";

/**
 * Country / dial-code picker shared by sign-in, the profile and the booking confirm step.
 *
 * A real <select> sits invisibly over a compact face ("🇳🇵 +977"). So the closed picker stays narrow
 * beside the phone box, while opening it uses the device's own list: on a phone that is the native
 * scrolling sheet, on a desktop a list you can type into ("ku" jumps to Kuwait) — which is why each
 * option starts with the country's name. The value is the ISO-2 code, not the dial code: several
 * countries share one (+1 is the US and Canada), and the country is stored separately from the phone.
 */
export function CountrySelect({
  value,
  onChange,
  fieldClass,
  id,
  disabled,
}: {
  value: string;
  onChange: (code: string) => void;
  /** The surrounding form's input styling, so the picker matches the phone box beside it. */
  fieldClass: string;
  id?: string;
  disabled?: boolean;
}) {
  const country = countryByCode(value) ?? DEFAULT_COUNTRY;
  return (
    <div className="relative w-[6.75rem] shrink-0">
      <select
        id={id}
        aria-label="Country code"
        value={country.code}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
      >
        {COUNTRIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name} ({c.dial})
          </option>
        ))}
      </select>
      <div
        aria-hidden="true"
        className={`${fieldClass} pointer-events-none flex w-full items-center justify-between gap-1 px-2.5 peer-focus-visible:ring-2 peer-focus-visible:ring-accent peer-disabled:opacity-60`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="text-lg leading-none">{country.flag}</span>
          <span className="truncate text-sm tabular-nums">{country.dial}</span>
        </span>
        <svg width="10" height="10" viewBox="0 0 10 10" className="shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 3.5 5 6.5 8 3.5" />
        </svg>
      </div>
    </div>
  );
}
