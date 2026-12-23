"use client";

import { useId } from "react";
import { createPortal } from "react-dom";
import { useChristmas } from "./christmas";

/** Rests on top of the logo's "y", clear of the letters. The logo's wrapper must be `position: relative`. */
export function SantaCap() {
  const id = useId();
  if (!useChristmas()) return null;
  return (
    <svg aria-hidden viewBox="0 0 64 56" width="22" height="19.25" style={{ position: "absolute", right: -3.5, top: -12.6, transformOrigin: "45% 96%", transform: "rotate(6deg)", overflow: "visible", pointerEvents: "none" }}>
      <defs><linearGradient id={id} x1="0" x2="1" y1="0" y2="1"><stop stopColor="#f0504e"/><stop offset=".5" stopColor="#d22832"/><stop offset="1" stopColor="#96141f"/></linearGradient></defs><path d="M8 44C9 24 17 7 32 4c14-3 25 6 28 21l-7 3c-3-5-7-8-12-8 5 7 8 15 9 24Z" fill={`url(#${id})`}/><path d="M41 20c-5-1-9 1-12 5" fill="none" stroke="#7d101b" strokeWidth="2.2" strokeLinecap="round" opacity=".5"/><path d="M14 33c2-10 7-18 15-21" fill="none" stroke="#ffa79d" strokeWidth="2.6" strokeLinecap="round" opacity=".65"/><rect x="3" y="40" width="52" height="14" rx="7" fill="#fff"/><path d="M8 51.500c12 2.500 30 2.500 42 0" fill="none" stroke="#c9d6e6" strokeWidth="2.400" strokeLinecap="round"/><circle cx="57" cy="29" r="6.500" fill="#fff"/><path d="M53 33c2.500 2.500 6 2.500 8 0" fill="none" stroke="#c9d6e6" strokeWidth="2" strokeLinecap="round"/>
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
