/* eslint-disable @next/next/no-html-link-for-pages -- these pages sit in a different root layout from the marketplace, so every link here is meant to be a full page load */
// Marketplace header and footer for /blogs, as in the approved blog mockup.
import { BlogAccountLink } from "./blog-account-link";

const LOGO = "/images/brand/zennly-logo.png";

const MENU = [
  { label: "Find a studio", href: "/search" },
  { label: "Collections", href: "/collections/recovery-rituals" },
  { label: "Blogs", href: "/blogs" },
  { label: "For Businesses", href: "/businesses" },
];

const CSS = `.zbn{border-bottom:1px solid #e6e4df;background:#fff;color:#1b1b1a}.zbn a,.zbf a{color:inherit;text-decoration:none}
.zbn-in{max-width:1280px;margin:0 auto;height:64px;padding:0 24px;display:flex;align-items:center;justify-content:space-between}
.zbn img,.zbf img{height:28px;width:auto;display:block}
.zbn-end{display:flex;align-items:center;gap:12px;font-size:14px;font-weight:500}
.zbn-pill,.zbn summary{padding:8px 16px;border-radius:999px;border:1px solid rgba(27,27,26,.25)}
.zbn-biz{font-family:var(--zb-mono),monospace}
.zbn details{position:relative}.zbn summary{list-style:none;cursor:pointer}.zbn summary::-webkit-details-marker{display:none}
.zbn-panel{position:absolute;right:0;top:calc(100% + 8px);z-index:2000;min-width:200px;padding:8px;border-radius:16px;background:#fff;box-shadow:0 8px 30px rgba(0,0,0,.15);display:flex;flex-direction:column}
.zbn-panel a{padding:12px 14px;border-radius:10px}.zbn-panel a:hover{background:rgba(0,0,0,.05)}
.zbf{background:#f1f1f1;border-top:1px solid #e6e4df;color:#6b6b66;font-size:14px}
.zbf-in{max-width:1100px;margin:0 auto;padding:56px 24px}
.zbf-grid{display:grid;grid-template-columns:2fr 1fr 1fr;gap:40px}
.zbf-grid p{margin:8px 0 0;max-width:300px;line-height:1.5}
.zbf-col{display:flex;flex-direction:column;gap:8px}.zbf-col b{font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;margin-bottom:4px}
.zbf small{display:block;margin-top:48px;font-size:12px}
@media(max-width:700px){.zbn-end>.zbn-wide{display:none}.zbf-grid{grid-template-columns:1fr 1fr}.zbf-grid>:first-child{grid-column:span 2}}`;

export function BlogNav() {
  return (
    <header className="zbn">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="zbn-in">
        <a href="/">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO} alt="Zennly" />
        </a>
        <div className="zbn-end">
          <BlogAccountLink className="zbn-wide" />
          <a href="/businesses" className="zbn-wide zbn-pill zbn-biz">
            For Businesses
          </a>
          <details>
            <summary>Menu</summary>
            <nav className="zbn-panel" aria-label="Main menu">
              {MENU.map((l) => (
                <a key={l.href} href={l.href}>
                  {l.label}
                </a>
              ))}
              <BlogAccountLink />
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

const COLUMNS = [
  {
    heading: "Discover",
    links: [
      { label: "Massage", href: "/search?what=Massage" },
      { label: "Facials", href: "/search?what=Facial" },
      { label: "Yoga & Movement", href: "/search?what=Yoga" },
      { label: "Recovery", href: "/collections/recovery-rituals" },
    ],
  },
  {
    heading: "Company",
    links: [
      { label: "About", href: "/about-us" },
      { label: "Blogs", href: "/blogs" },
      { label: "For Businesses", href: "/businesses" },
      { label: "Terms", href: "/terms" },
      { label: "Privacy", href: "/privacy" },
    ],
  },
];

export function BlogFooter() {
  return (
    <footer className="zbf">
      <div className="zbf-in">
        <div className="zbf-grid">
          <div>
            <a href="/" aria-label="Zennly home">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={LOGO} alt="Zennly" />
            </a>
            <p>A calmer way to discover and book wellness &amp; self-care near you.</p>
          </div>
          {COLUMNS.map((c) => (
            <nav key={c.heading} className="zbf-col" aria-label={c.heading}>
              <b>{c.heading}</b>
              {c.links.map((l) => (
                <a key={l.label} href={l.href}>
                  {l.label}
                </a>
              ))}
            </nav>
          ))}
        </div>
        <small>© 2026 Zennly.</small>
      </div>
    </footer>
  );
}
