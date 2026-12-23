import { realProviders } from "../providers-real";
import type { BlogPost } from "./types";

// Markup for the marketplace /blogs pages (approved mockup design). Every value from a post is escaped here; nothing is passed through raw.

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function readableDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function studio(slug: string) {
  return realProviders.find((p) => p.slug === slug);
}

const SAMI = "/images/providers/sami-s-brow-and-lashes";
// Each post names its own photo in its JSON; this is only for one that forgot.
const cover = (p: BlogPost) => p.image ?? `${SAMI}/hero-reception.webp`;

export const categoryAnchor = (c: string) => c.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const CSS = `<style>
.zb{color:#1b1b1a;background:#fff}.zb *{box-sizing:border-box}.zb a{color:inherit;text-decoration:none}
.zb h1,.zb h2,.zb h3{font-family:inherit;color:#1b1b1a;font-weight:500;letter-spacing:-.02em;margin:0}
.zb-w{max-width:1100px;margin:0 auto;padding:24px}
.zb-hero{padding-top:72px;padding-bottom:36px}
.zb-kicker{margin:0;font-size:13px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:#6b6b66}
.zb-hero h1{margin-top:14px;font-size:clamp(34px,5vw,48px);line-height:1.02;max-width:860px}.zb-hero h1 em{font-style:normal;color:#3f6839}
.zb-sub{margin:22px 0 0;font-size:17px;line-height:1.5;color:#55554f;max-width:640px}
.zb-search{display:block;margin-top:32px;width:min(360px,100%);height:52px;padding:0 20px;border:1px solid #d9d6cf;border-radius:999px;font:inherit;font-size:16px;background:#fff}
.zb-pills{margin-top:26px;display:flex;gap:10px;flex-wrap:wrap}
.zb-pill{padding:10px 18px;border-radius:999px;border:1px solid #d9d6cf;font:inherit;font-size:14px;font-weight:500;background:#fff;color:#1b1b1a;cursor:pointer}
.zb-pill[aria-pressed=true]{background:#1b1b1a;border-color:#1b1b1a;color:#fff}
.zb-feature{display:flex;flex-wrap:wrap;border:1px solid #e6e4df;border-radius:24px;overflow:hidden;background:#f7f6f3}
.zb-feature__img{flex:1 1 440px;min-height:300px;background:center/cover #e8e4dc}
.zb-feature__body{flex:1 1 380px;padding:32px;display:flex;flex-direction:column;justify-content:center;gap:16px}
.zb-feature h2{font-size:32px;line-height:1.1}.zb-feature p{margin:0;font-size:17px;line-height:1.55;color:#55554f}
.zb-badge{align-self:flex-start;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#3f6839;background:#e6efe3;padding:6px 12px;border-radius:999px}
.zb-prices{margin-top:16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:12px}
.zb-price{background:#fff;border-radius:14px;padding:14px 12px;display:flex;flex-direction:column;gap:2px;color:#1b1b1a}
.zb-price small{font-size:12px;color:#6b6b66}.zb-price b{font-size:16px;font-weight:600}
.zb-feature .zb-prices{margin-top:0}
.zb-meta .zb-check{background:#e6efe3;color:#3f6839;font-weight:600;padding:4px 12px;border-radius:999px}
.zb-gallery{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.zb-gallery img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:18px;display:block}
.zb-read{font-size:14px;font-weight:600;text-decoration:underline}
.zb-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:28px}
.zb-card{border:1px solid #e6e4df;border-radius:20px;overflow:hidden;display:flex;flex-direction:column;background:#fff}
.zb-card:hover,.zb-feature:hover{border-color:#1b1b1a}.zb-card[hidden],.zb-empty[hidden]{display:none}
.zb-card__img{height:170px;background:center/cover #e8e4dc}
.zb-card__body{padding:22px;display:flex;flex-direction:column;gap:10px;flex:1}
.zb-cat{font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:#3f6839}
.zb-card h3{font-size:22px;line-height:1.15}.zb-card p{margin:0;font-size:15px;line-height:1.5;color:#55554f}
.zb-card__meta{margin-top:auto;padding-top:14px;display:flex;justify-content:space-between;font-size:13px;color:#6b6b66;border-top:1px solid #eeece7}
.zb-pages{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:36px}.zb-pages .zb-pill{min-width:44px}.zb-pages .zb-pill:disabled{opacity:.35;cursor:default}
.zb-h2row{font-size:26px!important;font-weight:600!important;margin-bottom:24px!important}
.zb-strip{border-radius:24px;background:#eef2ea;padding:40px;display:flex;flex-wrap:wrap;gap:32px;align-items:center;justify-content:space-between}
.zb-strip h2{font-size:30px;line-height:1.1}.zb-strip p{margin:12px 0 0;font-size:17px;line-height:1.5;color:#55554f}
.zb-studios{display:flex;gap:14px;flex-wrap:wrap}
.zb-studio{display:flex;gap:12px;align-items:center;background:#fff;border-radius:16px;padding:12px 18px 12px 12px;border:1px solid #d9e2d4}
.zb-studio i{width:52px;height:52px;border-radius:12px;background:center/cover}.zb-studio b{display:block;font-weight:600}.zb-studio small{font-size:13px;color:#6b6b66}
.zb-crumb{padding-bottom:0;font-size:14px;color:#6b6b66}.zb-crumb a{text-decoration:underline}
.zb-title{padding-top:20px;padding-bottom:8px}.zb-title h1{font-size:clamp(32px,4.5vw,40px);line-height:1.06;max-width:760px}
.zb-meta{margin-top:20px;display:flex;gap:18px;align-items:center;flex-wrap:wrap;font-size:14px;color:#6b6b66}
.zb-meta i{width:28px;height:28px;border-radius:50%;background:#3f6839;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;font-style:normal;margin-right:8px}
.zb-cover{height:320px;border-radius:24px;background:center/cover #e8e4dc}
.zb-cols{padding-top:24px;display:flex;gap:48px;align-items:flex-start}
.zb-body{flex:1;min-width:0;font-size:16px;line-height:1.65;color:#33332f}
.zb-body p{margin:16px 0 0;font-size:16px;line-height:1.65;color:#33332f}
.zb-body h2{margin:44px 0 0;font-size:26px;line-height:1.1;scroll-margin-top:90px}
.zb-body ul{margin:16px 0 0;padding-left:22px;list-style:disc}.zb-body li{margin-top:8px;list-style:disc}
.zb-body li a{text-decoration:underline}
.zb-answer{border:1px solid #d9e2d4;background:#f4f8f2;border-radius:20px;padding:20px}
.zb-answer p{margin:10px 0 0;font-size:17px;line-height:1.5;color:#1b1b1a}
.zb-table{margin-top:16px;overflow-x:auto}.zb-table table{width:100%;border-collapse:collapse;border-top:1px solid #1b1b1a}
.zb-table th,.zb-table td{text-align:left;padding:14px 10px 14px 0;border-bottom:1px solid #eeece7;font-size:15px}.zb-table th{font-weight:600}
.zb-faq{margin-top:14px;border-bottom:1px solid #e6e4df}.zb-faq details{border-top:1px solid #e6e4df;padding:18px 0}
.zb-faq summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;gap:16px;font-weight:600}.zb-faq summary::-webkit-details-marker{display:none}
.zb-faq summary::after{content:"+";font-size:24px;line-height:1;color:#6b6b66;transition:transform .15s}.zb-faq details[open] summary::after{transform:rotate(45deg)}
.zb-faq p{margin:12px 0 0;color:#55554f}
.zb-body .zb-note{margin-top:20px;font-size:13px;color:#6b6b66;font-style:italic}
.zb-side{flex:0 0 290px;position:sticky;top:24px;display:flex;flex-direction:column;gap:20px}
.zb-book{border:1px solid #d9d6cf;border-radius:22px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.06)}
.zb-book__img{height:110px;background:center/cover #e8e4dc}.zb-book__body{padding:20px}
.zb-book__name{margin-top:6px;font-size:22px;font-weight:600;line-height:1.2}.zb-book__loc{font-size:14px;color:#6b6b66}
.zb a.zb-btn{margin-top:16px;display:block;text-align:center;background:#55704f;color:#fff;font-weight:600;padding:14px;border-radius:999px}
.zb-pay{margin-top:10px;text-align:center;font-size:12px;color:#6b6b66}
.zb-toc{border:1px solid #e6e4df;border-radius:22px;padding:20px;display:flex;flex-direction:column;gap:10px;font-size:15px}
.zb-toc .zb-kicker{font-size:12px}
.zb-bar{display:none}
@media(max-width:900px){.zb-gallery{grid-template-columns:repeat(2,minmax(0,1fr))}.zb-grid{grid-template-columns:minmax(0,1fr)}.zb-cols{flex-direction:column;align-items:stretch}.zb-side{position:static;flex:none}.zb-cover{height:200px;border-radius:18px}.zb-hero{padding-top:40px}.zb-strip{padding:24px}
.zb-bar{display:flex;position:sticky;bottom:0;z-index:5;background:#fff;border-top:1px solid #e6e4df;padding:12px 16px;align-items:center;justify-content:space-between;gap:12px;box-shadow:0 -8px 24px rgba(0,0,0,.06)}
.zb-bar b{font-size:15px;font-weight:600}.zb .zb-bar a.zb-btn{margin:0;padding:12px 20px}}
</style>`;

type Studio = NonNullable<ReturnType<typeof studio>>;

const SAMIS = "sami-s-brow-and-lashes";
// Price boxes: [label, exact service name]. The price and time are read from the studio's listing, never typed here.
export const PRICE_BOXES: Record<string, { studio: string; items: [string, string][] }> = {
  "lash-extensions-price-kathmandu": { studio: SAMIS, items: [["Classic", "Classic Lash Extension"], ["Mega volume", "Mega Volume Lash Extensions"], ["Refill, from", "Lash extension refill - From"]] },
  "classic-vs-hybrid-vs-volume-lashes": { studio: SAMIS, items: [["Classic", "Classic Lash Extension"], ["Hybrid", "Natural Volume Hybrid"], ["Mega volume", "Mega Volume Lash Extensions"]] },
  "lash-extension-refill-and-removal": { studio: SAMIS, items: [["Refill, from", "Lash extension refill - From"], ["Removal", "Lash Extension Removal"]] },
  "lash-lift-vs-lash-extensions": { studio: SAMIS, items: [["Lash lift", "Lash Lift"], ["Lift + tint", "Lash Lift With Tint"], ["Classic set", "Classic Lash Extension"]] },
  "brow-lamination-kathmandu": { studio: SAMIS, items: [["Lamination", "Brow Lamination"], ["HD brows", "High Definition Brows (HD Brows)"], ["Tint", "Sculpting Tint"]] },
  "hd-brows-vs-brow-lamination-vs-tint": { studio: SAMIS, items: [["HD brows", "High Definition Brows (HD Brows)"], ["Lamination", "Brow Lamination"], ["Tint", "Sculpting Tint"]] },
  "gel-nails-price-kathmandu": { studio: SAMIS, items: [["Soft gel", "Soft Gel"], ["Gel X", "Gel X"], ["Extensions", "Gel Nail Extensions"]] },
  "manicure-pedicure-price-kathmandu": { studio: SAMIS, items: [["Classic manicure", "Classic Manicure"], ["Classic pedicure", "Classic Pedicure"], ["Luxury pedicure", "Luxury Pedicure"]] },
  "lip-blush-price-nepal": { studio: SAMIS, items: [["First session", "Lip Blush (1st session)"], ["Within 12 weeks", "Touch UP Within 12 Weeks"], ["After 1 year", "Touch UP After 1 Year"]] },
  "microblading-nano-brows-price-nepal": { studio: SAMIS, items: [["Nano brows", "Nano Brows"], ["Combo brows", "Combo Brows"], ["Shading", "Shading"]] },
  "thai-massage-kathmandu-what-to-expect": { studio: "nuad-thai-spa", items: [["90 minutes", "BANGKOK PACKAGE - 90min"], ["120 minutes", "BANGKOK PACKAGE - 120min"]] },
  "herbal-compress-massage-nepal": { studio: "nuad-thai-spa", items: [["Herbal compress", "HERBAL BALL COMPRESS (2 pc)"], ["Herbal balm", "HERBAL BALM"]] },
};

function priceBoxes(post: BlogPost): string {
  const cfg = PRICE_BOXES[post.slug];
  if (!cfg) return "";
  const boxes = cfg.items.map(([label, name]) => {
    const s = studio(cfg.studio)?.services.find((x) => x.name === name);
    if (!s) throw new Error(`${post.slug}: "${name}" is not in ${cfg.studio}'s listing`);
    return `<span class="zb-price"><small>${esc(label)}</small><b>NPR ${s.price.toLocaleString("en-US")}</b><small>${s.durations[0]} min</small></span>`;
  });
  return `<div class="zb-prices">${boxes.join("")}</div>`;
}
// Our own photos go through Next's resizer (a few hundred KB each as uploaded). `w` must be one of its default widths.
const sized = (src: string, w: 640 | 828 | 1920) => (src.startsWith("/") ? `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75` : src);
const bg = (src: string, w: 640 | 828 | 1920) => `style="background-image:url('${esc(sized(src, w))}')"`;

function card(p: BlogPost): string {
  return `<a href="/blogs/${p.slug}" class="zb-card" data-cat="${esc(p.category)}" data-q="${esc(`${p.h1} ${p.description} ${p.keyword}`.toLowerCase())}">
        <div class="zb-card__img" ${bg(cover(p), 828)}></div>
        <div class="zb-card__body">
          <span class="zb-cat">${esc(p.category)}</span>
          <h3>${esc(p.h1)}</h3>
          <p>${esc(p.description)}</p>
          <div class="zb-card__meta"><span>${readableDate(p.published)}</span><span>${p.readMinutes} min</span></div>
        </div>
      </a>`;
}

function moreGuides(post: BlogPost, all: BlogPost[]): string {
  const picks = [...post.related.map((s) => all.find((p) => p.slug === s)), ...all].filter((p): p is BlogPost => Boolean(p) && p!.slug !== post.slug);
  return `<section class="zb-w">
    <h2 class="zb-h2row">More guides</h2>
    <div class="zb-grid">${[...new Set(picks)].slice(0, 3).map(card).join("\n")}</div>
  </section>`;
}

export function articleHtml(post: BlogPost, all: BlogPost[]): string {
  const updated = post.updated ?? post.published;
  const studios = post.studios.map(studio).filter((s): s is Studio => Boolean(s));
  const sections = post.sections
    .map((s, i) => {
      const body = s.body.map((p) => `<p>${esc(p)}</p>`).join("\n");
      const bullets = s.bullets ? `<ul>\n${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("\n")}\n</ul>` : "";
      const table = s.table
        ? `<div class="zb-table"><table><thead><tr>${s.table.head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${s.table.rows
            .map((r) => `<tr>${r.map((x) => `<td>${esc(x)}</td>`).join("")}</tr>`)
            .join("")}</tbody></table></div>`
        : "";
      return `<h2 id="s${i}">${esc(s.h2)}</h2>\n${body}\n${bullets}\n${table}`;
    })
    .join("\n");
  const studioList = studios.length
    ? `<h2>Book it on Zennly</h2>
<ul>
${studios.map((s) => `<li><a href="/providers/${s.slug}">${esc(s.name)}</a>, ${esc(s.location)}. See services and prices.</li>`).join("\n")}
</ul>
<p>Prices are those the studio lists on Zennly at the time of writing and can change. You pay at the studio.</p>`
    : "";
  const faq = post.faq.map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join("\n");
  const sources = post.sources.length
    ? `<h2>Sources</h2>\n<ul>\n${post.sources.map((s) => `<li><a href="${esc(s.url)}" rel="noopener nofollow">${esc(s.label)}</a></li>`).join("\n")}\n</ul>`
    : "";
  const first = studios[0];
  const href = first ? `/providers/${first.slug}` : "/search";
  const toc = [...post.sections.map((s, i) => [`s${i}`, s.h2]), ["faq", "Questions people ask"]];

  return `${CSS}
<main class="zb">
  <div class="zb-w zb-crumb"><a href="/blogs">Blogs</a> / ${esc(post.category)}</div>
  <section class="zb-w zb-title">
    <h1>${esc(post.h1)}</h1>
    <div class="zb-meta"><span><i>Z</i>By Zennly</span><span>Updated <time datetime="${updated}">${readableDate(updated)}</time></span><span>${post.readMinutes} min read</span>${PRICE_BOXES[post.slug] ? '<span class="zb-check">Prices checked against studio listing</span>' : ""}</div>
  </section>
  <section class="zb-w"><div class="zb-cover" role="img" aria-label="${esc(post.h1)}" ${bg(cover(post), 1920)}></div></section>
  <div class="zb-w zb-cols">
    <article class="zb-body">
      <div class="zb-answer"><span class="zb-cat">The short answer</span><p data-answer>${esc(post.answer)}</p>${priceBoxes(post)}</div>
${post.intro.map((p) => `<p>${esc(p)}</p>`).join("\n")}
${sections}
${studioList}
      <h2 id="faq">Questions people ask</h2>
      <div class="zb-faq">${faq}</div>
${sources}
      <p class="zb-note">General guidance only, not medical advice. If you are pregnant, have a skin condition or allergy, or take blood thinners, ask the studio or a doctor before a treatment.</p>
    </article>
    <aside class="zb-side">
      <div class="zb-book">
        ${first ? `<div class="zb-book__img" ${bg(first.image, 828)}></div>` : ""}
        <div class="zb-book__body">
          <div class="zb-cat">Book on Zennly</div>
          <div class="zb-book__name">${first ? esc(first.name) : "Find a studio"}</div>
          ${first ? `<div class="zb-book__loc">${esc(first.location)}</div>` : ""}
          <a href="${href}" class="zb-btn">See services and prices</a>
          <div class="zb-pay">You pay at the studio</div>
        </div>
      </div>
      <nav class="zb-toc" aria-label="On this page"><span class="zb-kicker">On this page</span>${toc.map(([id, t]) => `<a href="#${id}">${esc(t)}</a>`).join("")}</nav>
    </aside>
  </div>
  ${first ? `<section class="zb-w"><h2 class="zb-h2row">Inside ${esc(first.name)}</h2><div class="zb-gallery">${(first.gallery ?? []).map((src, i) => `<img src="${esc(sized(src, 828))}" alt="${esc(`${first.name}, photo ${i + 1}`)}" loading="lazy" decoding="async">`).join("")}</div></section>` : ""}
  ${moreGuides(post, all)}
  ${first ? `<div class="zb-bar"><b>${esc(first.name)}</b><a href="${href}" class="zb-btn">See prices</a></div>` : ""}
</main>`;
}

const FILTER_JS = `<script>(function(){
  var SIZE=9,q=document.getElementById("zb-q"),cat="",page=1,cards=Array.prototype.slice.call(document.querySelectorAll("#zb-grid .zb-card")),pills=document.querySelectorAll(".zb-pills .zb-pill"),empty=document.getElementById("zb-empty"),nav=document.getElementById("zb-pages");
  function btn(label,to,current,off){var b=document.createElement("button");b.type="button";b.className="zb-pill";b.textContent=label;b.disabled=off;if(current){b.setAttribute("aria-pressed","true");b.setAttribute("aria-current","page")}b.addEventListener("click",function(){page=to;run();document.getElementById("zb-grid").scrollIntoView()});nav.appendChild(b)}
  function run(){var t=q.value.toLowerCase().trim();
    var hits=cards.filter(function(c){c.hidden=true;return(!cat||c.dataset.cat===cat)&&c.dataset.q.indexOf(t)>-1});
    var pages=Math.ceil(hits.length/SIZE);
    hits.slice((page-1)*SIZE,page*SIZE).forEach(function(c){c.hidden=false});
    empty.hidden=hits.length>0;nav.textContent="";
    if(pages<2)return;
    btn("Previous",page-1,false,page===1);
    for(var i=1;i<=pages;i++)btn(String(i),i,i===page,false);
    btn("Next",page+1,false,page===pages)}
  q.addEventListener("input",function(){page=1;run()});
  pills.forEach(function(b){b.addEventListener("click",function(){cat=b.dataset.cat;page=1;pills.forEach(function(x){x.setAttribute("aria-pressed",x===b)});run()})});
  run();
})();</script>`;

export function indexHtml(all: BlogPost[]): string {
  const cats = [...new Set(all.map((p) => p.category))].sort();
  const top = all.find((p) => p.slug === "lash-extensions-price-kathmandu") ?? all[0];
  const pill = (value: string, label: string) => `<button type="button" class="zb-pill" data-cat="${esc(value)}" aria-pressed="${!value}">${esc(label)}</button>`;
  return `${CSS}
<main class="zb">
  <section class="zb-w zb-hero">
    <p class="zb-kicker">Zennly guides · Kathmandu</p>
    <h1>Know what it costs <em>before</em> you book.</h1>
    <p class="zb-sub">Plain guides to lashes, brows, nails, massage and spa visits in Kathmandu, with the prices studios actually list.</p>
    <input class="zb-search" type="search" id="zb-q" placeholder="Search guides, e.g. lash price" aria-label="Search guides">
    <div class="zb-pills">${pill("", "All guides")}${cats.map((c) => pill(c, c)).join("")}</div>
  </section>
  <section class="zb-w">
    <a href="/blogs/${top.slug}" class="zb-feature">
      <div class="zb-feature__img" ${bg(cover(top), 1920)}></div>
      <div class="zb-feature__body">
        <span class="zb-badge">${esc(top.category)} · Featured</span>
        <h2>${esc(top.h1)}</h2>
        <p>${esc(top.description)}</p>
        ${priceBoxes(top)}
        <span class="zb-read">Read the guide · ${top.readMinutes} min</span>
      </div>
    </a>
  </section>
  <section class="zb-w">
    <h2 class="zb-h2row">Latest guides</h2>
    <div class="zb-grid" id="zb-grid">
      ${all.map(card).join("\n      ")}
    </div>
    <p id="zb-empty" class="zb-empty" hidden>No guides match that search.</p>
    <nav id="zb-pages" class="zb-pages" aria-label="Guide pages"></nav>
  </section>
  <section class="zb-w">
    <div class="zb-strip">
      <div><h2>Ready to book? Start with a studio.</h2><p>Every guide links to studios you can book on Zennly. You pay at the studio.</p></div>
      <div class="zb-studios">${realProviders.map((s) => `<a class="zb-studio" href="/providers/${s.slug}"><i ${bg(s.image, 640)}></i><span><b>${esc(s.name)}</b><small>${esc(s.location)}</small></span></a>`).join("")}</div>
    </div>
  </section>
  ${FILTER_JS}
</main>`;
}
