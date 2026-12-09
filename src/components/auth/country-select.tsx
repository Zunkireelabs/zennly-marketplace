"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { COMMON_COUNTRIES, COUNTRIES, countryByCode, DEFAULT_COUNTRY, searchCountries, type Country } from "@/lib/auth/countries";

/**
 * Country / dial-code picker shared by sign-in, the profile and the booking confirm step.
 *
 * Closed: a compact "🇳🇵 +977 ⌄" button. Open: a bottom sheet on a phone, a popover under the button
 * from `sm` up. Either way a search box on top (name, ISO code or dial digits), the common countries,
 * then everyone A–Z. Each row is a big flag + dial code with the country name small beside it: the name
 * is what tells apart countries that share a code (+1 US/Canada, +44 UK/Jersey). The value is the ISO-2
 * code, not the dial code, for the same reason.
 *
 * Rendered in place, not in a portal: the sign-in dialog is a modal <dialog> (top layer), and anything
 * portalled to <body> would sit underneath it.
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
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const dragFrom = useRef<number | null>(null);
  const uid = useId();

  const searching = query.trim() !== "";
  const matches = useMemo(() => (searching ? searchCountries(query) : []), [searching, query]);
  // The rows in the order they appear, which is the order the arrow keys walk.
  const rows: Country[] = searching ? matches : [...COMMON_COUNTRIES, ...COUNTRIES];
  const optionId = (index: number) => `${uid}-opt-${index}`;

  const close = (refocus = true) => {
    setOpen(false);
    setQuery("");
    if (refocus) triggerRef.current?.focus();
  };
  const choose = (c: Country) => {
    onChange(c.code);
    close();
  };
  const openPicker = () => {
    if (disabled) return;
    setQuery("");
    setActive(Math.max(0, COMMON_COUNTRIES.findIndex((c) => c.code === country.code)));
    setOpen(true);
  };

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      // Inside a modal <dialog>, Escape would otherwise close the whole sign-in dialog.
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(rows.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (rows[active]) choose(rows[active]);
    } else if (e.key === "Tab") {
      close();
    }
  };

  const row = (c: Country, index: number, key: string) => {
    const selected = c.code === country.code;
    return (
      <li
        key={key}
        id={optionId(index)}
        role="option"
        aria-selected={selected}
        onClick={() => choose(c)}
        onPointerMove={() => active !== index && setActive(index)}
        className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-[var(--radius-sm)] px-3 py-1.5 ${
          selected ? "bg-primary/10" : index === active ? "bg-muted" : ""
        }`}
      >
        <span className="text-2xl leading-none" aria-hidden="true">
          {c.flag}
        </span>
        <span className="text-base font-medium tabular-nums text-foreground">{c.dial}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{c.name}</span>
        {selected && (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-primary" aria-hidden="true">
            <path d="m3.5 8.5 3 3 6-7" />
          </svg>
        )}
      </li>
    );
  };

  return (
    <div className="relative w-[6.75rem] shrink-0">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-label={`Country code: ${country.name} ${country.dial}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${uid}-list` : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : openPicker())}
        className={`${fieldClass} flex w-full items-center justify-between gap-1 px-2.5`}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="text-lg leading-none" aria-hidden="true">
            {country.flag}
          </span>
          <span className="truncate text-sm tabular-nums">{country.dial}</span>
        </span>
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
          className={`shrink-0 text-muted-foreground transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        >
          <path d="M2 3.5 5 6.5 8 3.5" />
        </svg>
      </button>

      {open && (
        <>
          {/* Backdrop: dims the page behind the sheet; invisible behind the popover. Either way a tap outside closes. */}
          <div aria-hidden="true" onClick={() => close()} className="fixed inset-0 z-40 bg-black/40 sm:bg-transparent" />
          <div
            onKeyDown={onKeyDown}
            className="fixed inset-x-0 bottom-0 z-50 flex h-[70dvh] max-h-[calc(100dvh-1rem)] flex-col rounded-t-[var(--radius-lg)] border border-border bg-card text-foreground shadow-[var(--shadow-modal)] sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-0 sm:top-full sm:mt-2 sm:h-auto sm:max-h-80 sm:w-[17.5rem] sm:rounded-[var(--radius-md)] sm:shadow-[var(--shadow-floating)]"
          >
            {/* Drag handle (phones): tap it, or drag it down, to close. */}
            <button
              type="button"
              aria-label="Close"
              onClick={() => close()}
              onPointerDown={(e) => {
                dragFrom.current = e.clientY;
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerUp={(e) => {
                if (dragFrom.current !== null && e.clientY - dragFrom.current > 48) close();
                dragFrom.current = null;
              }}
              className="flex h-7 shrink-0 touch-none items-center justify-center sm:hidden"
            >
              <span className="h-1.5 w-10 rounded-full bg-border" />
            </button>
            <div className="shrink-0 px-2 pb-2 pt-0 sm:pt-2">
              <input
                ref={searchRef}
                type="search"
                role="combobox"
                aria-expanded="true"
                aria-controls={`${uid}-list`}
                aria-activedescendant={rows[active] ? optionId(active) : undefined}
                aria-label="Search country or code"
                placeholder="Search country or code"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                className="h-11 w-full rounded-[var(--radius-sm)] border border-border bg-muted px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-foreground/40 focus-visible:ring-2 focus-visible:ring-accent sm:text-sm"
              />
            </div>
            <ul ref={listRef} id={`${uid}-list`} role="listbox" aria-label="Countries" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
              {searching ? (
                matches.length > 0 ? (
                  matches.map((c, i) => row(c, i, c.code))
                ) : (
                  <li role="presentation" className="px-3 py-6 text-center text-sm text-muted-foreground">
                    No country found
                  </li>
                )
              ) : (
                <>
                  <li role="presentation" className="px-3 pb-1 pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Common
                  </li>
                  {COMMON_COUNTRIES.map((c, i) => row(c, i, `common-${c.code}`))}
                  <li role="presentation" className="mx-3 my-2 border-t border-border" />
                  <li role="presentation" className="px-3 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    All countries
                  </li>
                  {COUNTRIES.map((c, i) => row(c, COMMON_COUNTRIES.length + i, c.code))}
                </>
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
