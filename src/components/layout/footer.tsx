import Image from "next/image";
import Link from "next/link";
import { MARKETING_SITE_HOME } from "@/lib/marketing-links";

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
    // Scoped tint (not bg-muted directly) so lightening the footer doesn't also lighten
    // the toggle pill/chip borders/card backgrounds that share the --muted token elsewhere.
    <footer className="relative z-10 border-t border-border bg-[#f1f1f1]">
      <div className="mx-auto max-w-7xl px-6 py-14">
        <div className="grid grid-cols-2 gap-10 sm:grid-cols-4">
          <div className="col-span-2 sm:col-span-2">
            <Link href="/" aria-label="Zennly home" className="inline-block">
              <Image
                src="/images/brand/zennly-logo.png"
                alt="Zennly"
                width={467}
                height={157}
                className="h-7 w-auto"
              />
            </Link>
            <p className="mt-2 max-w-xs text-sm text-muted-foreground">
              A calmer way to discover and book wellness &amp; self-care near you.
            </p>
          </div>

          {FOOTER_COLUMNS.map((column) => (
            <div key={column.title}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                {column.title}
              </p>
              <ul className="mt-3 flex flex-col gap-2">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link
                      href={link.href}
                      className="text-sm text-muted-foreground transition-colors duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] hover:text-foreground"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <p className="mt-12 text-xs text-muted-foreground">
          © {new Date().getFullYear()} Zennly.
        </p>
      </div>
    </footer>
  );
}
