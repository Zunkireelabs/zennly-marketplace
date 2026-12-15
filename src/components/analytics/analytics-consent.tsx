"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Script from "next/script";

/**
 * Google Analytics for the marketplace, loaded only after the visitor accepts. It is the same tag
 * the /businesses pages carry (marketing/src/_includes/base.njk), so one property covers zennly.io.
 * Production only, like the marketing site. The choice is remembered in localStorage; if storage is
 * blocked the banner simply shows again next visit and nothing loads.
 */
const GA_ID = "G-6LYQRZY03B";
const KEY = "zennly-analytics-consent";

type Choice = "granted" | "denied" | null;

/** ZMKT-100: on a phone the banner sits over the slots and cards; booking steps hide it below lg (the choice and GA are unaffected). */
export const isBookingStep = (path: string | null) => /^\/providers\/[^/]+\/book(\/|$)/.test(path ?? "");

function readChoice(): Choice {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === "granted" || v === "denied" ? v : null;
  } catch {
    return null;
  }
}

export function AnalyticsConsent() {
  // null until mounted, so server and first client render match (nothing shown, nothing loaded).
  const [choice, setChoice] = useState<Choice | undefined>(undefined);
  const onBooking = isBookingStep(usePathname());

  useEffect(() => {
    // Deliberate: localStorage only exists in the browser, so the choice can only be read after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setChoice(readChoice());
  }, []);

  if (process.env.NODE_ENV !== "production" || choice === undefined) return null;

  function decide(next: "granted" | "denied") {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      /* stays for this visit only */
    }
    setChoice(next);
  }

  return (
    <>
      {choice === "granted" && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
          <Script id="ga-init" strategy="afterInteractive">
            {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');`}
          </Script>
        </>
      )}
      {choice === null && (
        <div
          role="region"
          aria-label="Cookies"
          data-consent-banner
          className={`fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-xl items-center gap-2.5 rounded-[var(--radius-lg)] border border-border bg-card p-2.5 text-xs shadow-[var(--shadow-modal)] sm:gap-3 sm:p-4 sm:text-sm${onBooking ? " max-lg:hidden" : ""}`}
        >
          {/* ZMKT-100: below sm one slim row (short text), so it covers less of the booking page on a phone. */}
          <p className="text-muted-foreground max-sm:min-w-0 max-sm:flex-1">
            <span className="sm:hidden">We use analytics cookies.</span>
            <span className="hidden sm:inline">
              We use Google Analytics cookies to see how Zennly is used. Nothing loads unless you accept.
            </span>{" "}
            <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
              <span className="sm:hidden">Privacy</span>
              <span className="hidden sm:inline">Privacy Policy</span>
            </Link>
          </p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => decide("denied")}
              className="h-11 rounded-full border border-border px-3 text-sm font-semibold sm:h-10 sm:px-4 hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={() => decide("granted")}
              className="h-11 rounded-full bg-foreground px-3 text-sm font-semibold sm:h-10 sm:px-4 text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              Accept
            </button>
          </div>
        </div>
      )}
    </>
  );
}
