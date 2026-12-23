/* eslint-disable @next/next/no-html-link-for-pages -- these pages sit in a different root layout from the marketplace, so every link here is meant to be a full page load */
// Marketplace header for /blogs, as in the approved blog mockup.
import { SantaCap } from "@/components/festive/santa-cap";
import { BlogAccountLink } from "./blog-account-link";

const LOGO = "/images/brand/zennly-logo.png";

const MENU = [
  { label: "Find a studio", href: "/search" },
  { label: "Collections", href: "/collections/recovery-rituals" },
  { label: "Blogs", href: "/blogs" },
  { label: "For Businesses", href: "/businesses" },
];

const CSS = `.zbn{border-bottom:1px solid #e6e4df;background:#fff;color:#1b1b1a}.zbn a{color:inherit;text-decoration:none}
.zbn-in{max-width:1280px;margin:0 auto;height:64px;padding:0 24px;display:flex;align-items:center;justify-content:space-between}
.zbn img{height:28px;width:auto;display:block}
.zbn-end{display:flex;align-items:center;gap:12px;font-size:14px;font-weight:500}
.zbn-pill,.zbn summary{padding:8px 16px;border-radius:999px;border:1px solid rgba(27,27,26,.25)}
.zbn-biz{font-family:var(--zb-mono),monospace}
.zbn details{position:relative}.zbn summary{list-style:none;cursor:pointer}.zbn summary::-webkit-details-marker{display:none}
.zbn-panel{position:absolute;right:0;top:calc(100% + 8px);z-index:2000;min-width:200px;padding:8px;border-radius:16px;background:#fff;box-shadow:0 8px 30px rgba(0,0,0,.15);display:flex;flex-direction:column}
.zbn-panel a{padding:12px 14px;border-radius:10px}.zbn-panel a:hover{background:rgba(0,0,0,.05)}
@media(max-width:700px){.zbn-end>.zbn-wide{display:none}}`;

export function BlogNav() {
  return (
    <header className="zbn">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="zbn-in">
        <a href="/" style={{ position: "relative" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO} alt="Zennly" />
          <SantaCap />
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
