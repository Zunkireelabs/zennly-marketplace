import Image from "next/image";
import Link from "next/link";
import { SantaCap } from "@/components/festive/santa-cap";
import { MARKETING_SITE_HOME } from "@/lib/marketing-links";
import { FooterSleigh } from "@/components/festive/scenes";
import css from "./footer.module.css";

// Every footer link goes somewhere real: a "#" link is a dead end for visitors and gives search
// engines nothing to follow. Discover links open a search for that kind of treatment (free-text
// "what"), Recovery has its own collection. Careers is not listed until there is a page for it.
const FOOTER_COLUMNS = [
  {
    title: "Discover",
    links: [
      { label: "Massage", href: "/search?what=Massage" },
      { label: "Facials", href: "/search?what=Facial" },
      { label: "Yoga & Movement", href: "/search?what=Yoga" },
      { label: "Recovery", href: "/collections/recovery-rituals" },
    ],
  },
  {
    title: "Areas",
    links: [
      { label: "Spas in Kathmandu", href: "/areas/kathmandu" },
      { label: "Spas in Lalitpur", href: "/areas/lalitpur" },
      { label: "Spas in Lazimpat", href: "/areas/lazimpat" },
      { label: "Spas in Thamel", href: "/areas/thamel" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about-us" },
      { label: "Blogs", href: "/blogs" },
      { label: "For Businesses", href: MARKETING_SITE_HOME },
      { label: "Terms", href: "/terms" },
      { label: "Privacy", href: "/privacy" },
    ],
  },
];

export function Footer() {
  return (
    <footer className={css.footer}>
      <div className={css.inner}>
        <div className={css.grid}>
          <div className={css.brand}>
            <Link href="/" aria-label="Zennly home" className={css.home}>
              <Image src="/images/brand/zennly-logo.png" alt="Zennly" width={467} height={157} className={css.logo} />
              <SantaCap />
            </Link>
            <p className={css.tagline}>A calmer way to discover and book wellness &amp; self-care near you.</p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <div key={column.title}>
              <p className={css.title}>{column.title}</p>
              <ul>
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className={css.legal}>© {new Date().getFullYear()} Zennly.</p>
      </div>
      <FooterSleigh />
    </footer>
  );
}
