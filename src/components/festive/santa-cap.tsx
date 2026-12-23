"use client";

import { createPortal } from "react-dom";
import { useChristmas } from "./christmas";

/** Sits on the logo's "z". The logo's wrapper must be `position: relative`. */
export function SantaCap() {
  if (!useChristmas()) return null;
  return (
    <svg aria-hidden viewBox="0 0 32 26" width="22" height="18" style={{ position: "absolute", left: -10, top: -8, transform: "rotate(-18deg)", pointerEvents: "none" }}>
      <path d="M5 20C7 8 15 2 23 4c4 1 6 5 6 10-3-4-6-5-8-3l3 9Z" fill="#c62f2f" />
      <rect x="2" y="18" width="25" height="6" rx="3" fill="#fff" stroke="#d9d9d9" />
      <circle cx="28.5" cy="15" r="3.2" fill="#fff" stroke="#d9d9d9" />
    </svg>
  );
}

/** The /businesses home page ships its header as raw HTML, so the cap is portalled onto that logo. */
export function HomeNavCap() {
  if (!useChristmas()) return null;
  const logo = document.querySelector("#v2-root a.v2-nav__logo");
  return (
    logo && (
      <>
        <style>{"#v2-root a.v2-nav__logo{position:relative}"}</style>
        {createPortal(<SantaCap />, logo)}
      </>
    )
  );
}
