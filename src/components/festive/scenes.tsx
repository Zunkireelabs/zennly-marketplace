"use client";

/* eslint-disable @next/next/no-img-element -- decorative art, nothing for next/image to optimise */
import { useEffect, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { useChristmas } from "./christmas";
import { isPaused, mountFlight, mountReindeer, mountSanta, mountSnow, subscribePause, togglePause } from "./scene";
import css from "./scenes.module.css";

const snowy: CSSProperties = { filter: "url(#xmas-snow)", overflow: "visible" };
const usePaused = () => useSyncExternalStore(subscribePause, isPaused, () => false);

// each drift's underside follows y=40 of 60, and `top` puts that line on the search box's edge
const SEARCH_SNOW = [
  { style: { left: "-10px", width: "92px", height: "36px", top: "-24px" }, d: "M6 58C2 36 14 12 54 10S160 18 196 42C180 48 146 42 128 44 118 46 118 56 110 56S104 46 94 44 76 46 72 50 58 56 56 48 40 46 36 54 26 60 20 58 8 60 6 58Z" },
  { style: { left: "25%", width: "215px", height: "38px", top: "-25px" }, d: "M4 42C16 32 28 30 44 18S76 10 96 20 128 14 146 18 184 26 197 42C188 46 172 42 156 44S128 48 112 45 82 42 70 46C66 50 67 56 63 56S60 48 56 48 52 58 47 58 44 48 40 45 14 44 4 42Z" },
  { style: { left: "67%", width: "84px", height: "30px", top: "-20px" }, d: "M4 42C24 38 40 18 66 24S104 8 124 18 158 38 196 42C180 48 160 44 146 46 140 58 128 58 124 46 100 42 84 50 60 45S16 46 4 42Z" },
  { style: { right: "-9px", width: "150px", height: "36px", top: "-24px" }, d: "M4 42C24 26 48 28 70 18S120 18 146 14 194 18 196 42C197 52 194 58 187 58S180 50 178 46 166 42 160 46 156 54 150 54 145 46 138 44 100 42 78 44 22 46 4 42Z" },
];

const CARD_SNOW = [
  { style: { left: "-11px", top: "-20px", width: "max(110px,14%)", height: "58px" }, d: "M6 50C2 30 14 8 54 6S150 4 194 20C176 32 146 26 128 30 118 34 118 46 110 46S104 34 94 32 76 36 72 44 58 48 56 40 40 38 36 48 26 60 20 58 8 58 6 50Z" },
  { style: { left: "21%", top: "-26px", width: "25%", height: "56px" }, d: "M4 32C16 20 28 22 44 10S76 6 96 14 128 8 146 12 184 16 197 26C188 38 172 30 156 33S128 40 112 35 82 34 70 36C66 40 67 48 63 48S60 40 56 40 52 56 47 56 44 42 40 39 14 42 4 32Z" },
  { style: { left: "51%", top: "-17px", width: "9%", height: "34px" }, wide: true, d: "M4 34C24 28 40 10 66 16S104 0 124 10 158 28 196 34C180 46 160 38 146 42 140 58 128 58 124 44 100 36 84 48 60 42S16 46 4 34Z" },
  { style: { left: "64%", top: "-23px", width: "17%", height: "46px" }, wide: true, d: "M4 32C16 20 28 22 44 10S76 6 96 14 128 8 146 12 184 16 197 26C188 38 172 30 156 33S128 40 112 35 82 34 70 36C66 40 67 48 63 48S60 40 56 40 52 56 47 56 44 42 40 39 14 42 4 32Z" },
  { style: { right: "-11px", top: "-21px", width: "max(130px,17%)", height: "60px" }, d: "M4 28C24 14 48 18 70 10S120 12 146 8 194 10 196 34C197 48 194 58 187 58S180 48 178 40 166 34 160 38 156 50 150 50 145 40 138 36 100 32 78 34 22 40 4 28Z" },
];

const BOX_SNOW = [
  { style: { left: "-8px", width: "110px", height: "28px", top: "-18px" }, d: SEARCH_SNOW[0].d },
  { style: { left: "25%", width: "190px", height: "28px", top: "-18px" }, d: SEARCH_SNOW[1].d },
  { style: { right: "-8px", width: "120px", height: "28px", top: "-18px" }, d: SEARCH_SNOW[3].d },
];

type Clump = { style: CSSProperties; d: string; wide?: boolean };

function Clumps({ shapes }: { shapes: Clump[] }) {
  return shapes.map(({ style, d, wide }) => (
    <svg key={d + String(style.left)} viewBox="0 0 200 60" preserveAspectRatio="none" className={wide ? css.wide : css.clump} style={{ ...style, ...snowy, position: "absolute" }}>
      <path fill="#fff" d={d} />
    </svg>
  ));
}

/** The one snow texture every drift shares. Rendered once, by the layout. */
export function SnowFilter() {
  if (!useChristmas()) return null;
  return (
    <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
      <defs>
        <filter id="xmas-snow" x="-6%" y="-60%" width="112%" height="240%" colorInterpolationFilters="sRGB">
<feGaussianBlur in="SourceAlpha" stdDeviation="4.5" result="b"/><feTurbulence type="fractalNoise" baseFrequency=".5" numOctaves="2" seed="4" result="n"/><feComposite in="b" in2="n" operator="arithmetic" k2="1" k3=".07" result="h"/>
<feDiffuseLighting in="h" surfaceScale="7" diffuseConstant="1.2" lightingColor="#fff"><feDistantLight azimuth="258" elevation="57"/></feDiffuseLighting>
<feColorMatrix values=".40 0 0 0 .60  0 .31 0 0 .69  0 0 .19 0 .81  0 0 0 1 0"/><feComposite in2="SourceAlpha" operator="in" result="s"/>
<feDropShadow in="s" dx="0" dy="0" stdDeviation="1.1" floodColor="#6c83a3" floodOpacity=".38" result="e"/><feDropShadow in="e" dx="0" dy="4" stdDeviation="4.5" floodColor="#3c5170" floodOpacity=".22"/></filter>
      </defs>
    </svg>
  );
}

/** Falling snow that fills its parent. */
function Flakes({ phone, desktop, className }: { phone: number; desktop: number; className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => mountSnow(canvas.current, phone, desktop), [phone, desktop]);
  return <canvas ref={canvas} className={className} />;
}

export function HeroSnow() {
  if (!useChristmas()) return null;
  return (
    <div aria-hidden className={css.fill}>
      <Flakes phone={24} desktop={60} className={css.fill} />
    </div>
  );
}

export function SearchSnow() {
  if (!useChristmas()) return null;
  return (
    <div aria-hidden className={`${css.fill} ${css.search}`}>
      <Clumps shapes={SEARCH_SNOW} />
    </div>
  );
}

/** Drifts resting on the top edge of the booking card. Its parent must be `position: relative`. */
export function BoxSnow() {
  if (!useChristmas()) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-0">
      <Clumps shapes={BOX_SNOW} />
    </div>
  );
}

/** Snow on the Curated / Verified / Book card. Its parent must be `position: relative`. */
export function CardSnow() {
  if (!useChristmas()) return null;
  return (
    <div aria-hidden className={css.fill}>
      <Flakes phone={22} desktop={55} className={css.cardFlakes} />
      <Clumps shapes={CARD_SNOW} />
      <svg viewBox="0 0 1000 60" preserveAspectRatio="none" className={css.heap} style={snowy}>
        <path fill="#fff" d="M0 60V32C70 14 150 30 230 42S400 57 500 55 700 51 790 37 930 16 1000 28V60Z" />
      </svg>
    </div>
  );
}

/** The booking header: a little falling snow, a snow line on its bottom edge and Santa riding along it. */
export function BookSnow() {
  const paused = usePaused();
  if (!useChristmas()) return null;
  return (
    <>
      <div aria-hidden className={css.fill}>
        <Flakes phone={18} desktop={45} className={css.fill} />
        <img src="/images/festive/sleigh.webp" alt="" className={css.ride} style={{ animationPlayState: paused ? "paused" : undefined }} />
        <svg viewBox="0 0 1000 60" preserveAspectRatio="none" className={css.ledge} style={snowy}>
          <path fill="#fff" d="M0 60V34C70 16 150 32 230 42S400 55 500 52 700 49 790 37 930 18 1000 30V60Z" />
        </svg>
      </div>
      <button type="button" onClick={togglePause} aria-label={paused ? "Play Christmas animations" : "Pause Christmas animations"} className={`${css.pause} ${css.bookPause}`}>
        <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden>
          <path d={paused ? "M4 1.5v13l10-6.5z" : "M3 2h4v12H3zM9 2h4v12H9z"} />
        </svg>
      </button>
    </>
  );
}

function Santa({ inGap }: { inGap?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => mountSanta(canvas.current), []);
  return (
    <div className={inGap ? `${css.peek} ${css.inGap}` : css.peek}>
      <canvas ref={canvas} />
    </div>
  );
}

/** Santa leaning in from the left edge; sits at the boundary where it is placed. */
export function SantaPeek({ inGap }: { inGap?: boolean }) {
  if (!useChristmas()) return null;
  return (
    <div aria-hidden className={css.edge}>
      <Santa inGap={inGap} />
    </div>
  );
}

function Reindeer({ small }: { small?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => mountReindeer(canvas.current), []);
  return (
    <div aria-hidden className={small ? `${css.buddy} ${css.small}` : css.buddy}>
      <canvas ref={canvas} />
      <svg viewBox="0 0 260 60" preserveAspectRatio="none" className={css.mound} style={snowy}>
        <path fill="#fff" d="M0 60C14 44 44 45 70 36S130 41 160 33 226 40 260 60Z" />
      </svg>
    </div>
  );
}

export function BusinessReindeer() {
  return useChristmas() ? <Reindeer /> : null;
}

/** A small reindeer that slides in from the right edge of a studio page when it is scrolled to (phones and tablets). */
export function StudioReindeer() {
  const still = useReducedMotion();
  if (!useChristmas()) return null;
  return (
    // The outer box is what's watched: the shifted one is clipped away until it arrives.
    <motion.div initial={still ? "in" : "out"} whileInView="in" className="-mx-6 overflow-x-clip lg:hidden">
      <motion.div variants={{ out: { x: "45%" }, in: { x: 0 } }} transition={{ duration: 0.9, ease: [0.2, 1.3, 0.4, 1] }}>
        <Reindeer small />
      </motion.div>
    </motion.div>
  );
}

/** Presents beside the offer card, popping up only while `show` is true. */
export function OfferGifts({ show }: { show: boolean }) {
  const paused = usePaused();
  if (!useChristmas()) return null;
  return (
    <div aria-hidden className={show ? `${css.gifts} ${css.on}` : css.gifts}>
      <img src="/images/festive/gifts.webp" alt="" style={{ animationPlayState: paused ? "paused" : undefined }} />
      <svg viewBox="0 0 400 60" preserveAspectRatio="none" style={snowy}>
        <path fill="#fff" d="M0 60C30 46 70 51 104 42S150 48 186 40 236 46 270 44 340 54 400 60Z" />
      </svg>
    </div>
  );
}

function Sleigh() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const bank = useRef<SVGSVGElement>(null);
  const paused = usePaused();
  useEffect(() => mountFlight(canvas.current, bank.current), []);
  return (
    <>
      <canvas ref={canvas} aria-hidden className={css.flight} />
      <svg ref={bank} aria-hidden viewBox="0 0 1440 90" preserveAspectRatio="none" className={css.bank}>
        <path fill="#fff" d="M0 44C90 24 170 28 270 38S470 26 590 34 800 46 930 32 1160 24 1260 36 1400 40 1440 32V64C1410 70 1396 62 1370 66S1330 82 1310 72 1250 64 1200 68 1130 80 1096 71 1010 62 950 68 890 84 862 72 780 64 720 68 640 78 610 70 520 62 470 67 410 82 384 71 300 62 240 68 180 81 150 71 60 62 0 68Z" />
      </svg>
      <button type="button" onClick={togglePause} aria-label={paused ? "Play Christmas animations" : "Pause Christmas animations"} className={css.pause}>
        <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden>
          <path d={paused ? "M4 1.5v13l10-6.5z" : "M3 2h4v12H3zM9 2h4v12H9z"} />
        </svg>
      </button>
    </>
  );
}

/** Snow bank and sleigh on top of the footer, home page only. The footer must be `position: relative`. */
export function FooterSleigh() {
  const home = usePathname() === "/";
  return useChristmas() && home ? <Sleigh /> : null;
}
