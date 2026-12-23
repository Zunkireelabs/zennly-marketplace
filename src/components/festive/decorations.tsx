"use client";

/* eslint-disable @next/next/no-img-element -- small decorative art, nothing for next/image to optimise */
import { useChristmas } from "./christmas";

// Art: Microsoft Fluent Emoji 3D (MIT), see public/images/festive/LICENSE-fluent-emoji.txt.
const art = (name: string, size: number | string, style?: React.CSSProperties, className?: string) => (
  <img src={`/images/festive/${name}.png`} alt="" className={className} style={{ width: size, height: "auto", ...style }} />
);

const MOTION = `@keyframes xm-peek{from{transform:translateX(-100%) rotate(24deg)}to{transform:translateX(0) rotate(24deg)}}
@keyframes xm-run{from{left:-260px}to{left:100%}}
@keyframes xm-hop{to{translate:0 -7px}}
.xm-peek{position:fixed;left:-34px;bottom:14%;width:clamp(84px,11vw,150px);z-index:30;pointer-events:none;transform:rotate(24deg);animation:xm-peek 1.2s 1s ease-out backwards}
.xm-run{position:absolute;bottom:10px;left:6%;display:flex;align-items:flex-end;animation:xm-run 20s linear infinite}
.xm-run>img{animation:xm-hop .4s ease-in-out infinite alternate}
@media (prefers-reduced-motion:reduce){.xm-peek,.xm-run,.xm-run>img{animation:none}}`;

/** Santa leaning in from the left edge of the home page. */
export function SantaPeek() {
  if (!useChristmas()) return null;
  return (
    <div aria-hidden className="xm-peek">
      <style>{MOTION}</style>
      {art("santa_claus_3d_default", "100%")}
    </div>
  );
}

/** Snow with icicles resting on the top edge of the home search box. */
export function SearchSnow() {
  if (!useChristmas()) return null;
  const drift = (left: string, width: string, path: string) => (
    <svg viewBox="0 0 200 60" preserveAspectRatio="none" style={{ position: "absolute", left, width, top: -14, height: 26, overflow: "visible" }}>
      {/* The same shape a little lower in blue gives the shaded underside, with no outline around the top. */}
      <path d={path} fill="#cddcf4" transform="translate(0 6)" />
      <path d={path} fill="#fff" />
    </svg>
  );
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 hidden sm:block">
      {drift("-1%", "9%", "M4 56C0 30 30 6 90 10s96 8 104 16c-8 12-40 4-60 10s-30 2-52 8-24 16-38 14Z")}
      {drift("24%", "30%", "M4 30C30 26 34 8 62 10s36 10 60 6 52 2 72 16c-10 8-30 0-46 6s-30-4-48 0-22-2-34 0v14c0 9-11 9-11 0V42c-3-4-6-4-9 0v5c0 7-9 7-9 0v-9C28 34 12 38 4 30Z")}
      {drift("68%", "11%", "M6 32C40 28 62 4 98 8s50 22 96 24c-18 10-34 2-48 8v8c0 8-12 8-12 0v-6c-30-8-44 4-66-4S30 40 6 32Z")}
      {drift("84%", "17%", "M4 30C40 26 52 10 100 12s70 14 96 20c-14 8-40 2-58 6s-22 0-30 4v10c0 8-12 8-12 0v-8c-6-6-10-4-12 2-1 7-11 7-11 0v-8C50 34 20 38 4 30Z")}
    </div>
  );
}

/** Santa, his deer and gifts running across a snowy night strip below the footer. */
export function FooterParade() {
  if (!useChristmas()) return null;
  return (
    <div aria-hidden style={{ position: "relative", height: 130, overflow: "hidden", background: "linear-gradient(#1c3350,#3a5a7d)" }}>
      <style>{MOTION}</style>
      {art("snowman_3d", 84, { position: "absolute", right: "7%", bottom: 8 })}
      <div className="xm-run">
        {art("wrapped_gift_3d", 40)}
        {art("santa_claus_3d_default", 82)}
        {art("deer_3d", 74, { animationDelay: ".2s", transform: "scaleX(-1)" })}
        {art("deer_3d", 74, { animationDelay: ".4s", transform: "scaleX(-1)" })}
      </div>
      <svg viewBox="0 0 1200 40" preserveAspectRatio="none" style={{ position: "absolute", left: 0, bottom: -1, width: "100%", height: 26 }}>
        <path fill="#fff" d="M0 40V22Q60 2 140 20T300 18Q380 0 470 22T650 16Q730 4 820 24T1010 16Q1100 2 1200 22V40Z" />
      </svg>
    </div>
  );
}

/** The gift pile sliding in at the bottom right: only as wide as the margin beside the content. */
export function BookingGifts({ className = "xl:block w-[min(240px,calc(50vw-520px))]" }: { className?: string }) {
  if (!useChristmas()) return null;
  return (
    <>
      <style>{`@keyframes xm-arrive{from{transform:translateX(120%)}}
.xm-arrive{animation:xm-arrive .9s .6s cubic-bezier(.2,1.3,.4,1) backwards}
@media (prefers-reduced-motion:reduce){.xm-arrive{animation:none}}`}</style>
      <img aria-hidden src="/images/festive/gifts.webp" alt="" className={`xm-arrive pointer-events-none fixed bottom-2 right-2 z-10 hidden ${className}`} />
    </>
  );
}
