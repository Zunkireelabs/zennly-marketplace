import type { BlogPost } from "./types";
import p0 from "@/content/blog/best-spas-in-kathmandu.json";
import p1 from "@/content/blog/bridal-beauty-timeline-nepal.json";
import p2 from "@/content/blog/brow-lamination-kathmandu.json";
import p3 from "@/content/blog/classic-vs-hybrid-vs-volume-lashes.json";
import p4 from "@/content/blog/eyebrow-threading-price-kathmandu.json";
import p5 from "@/content/blog/gel-nails-price-kathmandu.json";
import p6 from "@/content/blog/hd-brows-vs-brow-lamination-vs-tint.json";
import p7 from "@/content/blog/herbal-compress-massage-nepal.json";
import p8 from "@/content/blog/how-to-book-a-spa-online-nepal.json";
import p9 from "@/content/blog/lash-extension-refill-and-removal.json";
import p10 from "@/content/blog/lash-extensions-price-kathmandu.json";
import p11 from "@/content/blog/lash-lift-vs-lash-extensions.json";
import p12 from "@/content/blog/lip-blush-price-nepal.json";
import p13 from "@/content/blog/manicure-pedicure-price-kathmandu.json";
import p14 from "@/content/blog/microblading-nano-brows-price-nepal.json";
import p15 from "@/content/blog/spa-and-salon-in-lazimpat-thamel.json";
import p16 from "@/content/blog/spa-prices-kathmandu.json";
import p17 from "@/content/blog/thai-massage-kathmandu-what-to-expect.json";
import p18 from "@/content/blog/thai-vs-swedish-vs-deep-tissue-massage.json";
import p19 from "@/content/blog/spa-in-lalitpur.json";
import p20 from "@/content/blog/haircut-price-kathmandu.json";
import p21 from "@/content/blog/hair-colour-keratin-price-kathmandu.json";
import p22 from "@/content/blog/facial-price-kathmandu.json";
import p23 from "@/content/blog/waxing-price-kathmandu.json";
import p24 from "@/content/blog/foot-massage-price-kathmandu.json";
import p25 from "@/content/blog/head-massage-price-kathmandu.json";
import p26 from "@/content/blog/oil-massage-price-kathmandu.json";
import p27 from "@/content/blog/couple-spa-kathmandu.json";
import p28 from "@/content/blog/sauna-steam-jacuzzi-kathmandu.json";
import p29 from "@/content/blog/body-scrub-price-kathmandu.json";
import p30 from "@/content/blog/pregnancy-massage-kathmandu.json";
import p31 from "@/content/blog/spa-after-trekking-kathmandu.json";
import p32 from "@/content/blog/spa-gift-voucher-kathmandu.json";
import p33 from "@/content/blog/hair-smoothening-price-kathmandu.json";
import p34 from "@/content/blog/hair-spa-treatment-price-kathmandu.json";
import p35 from "@/content/blog/mens-grooming-price-kathmandu.json";
import p36 from "@/content/blog/hair-styling-blow-dry-price-kathmandu.json";
import p37 from "@/content/blog/nuad-thai-spa-price-list-kathmandu.json";
import p38 from "@/content/blog/spa-packages-kathmandu.json";
import p39 from "@/content/blog/pre-wedding-spa-package-kathmandu.json";
import p40 from "@/content/blog/spa-day-kathmandu.json";
import p41 from "@/content/blog/hair-salon-in-kathmandu.json";

// Posts are JSON files in src/content/blog. Add a file, add its import here, newest first.
const POSTS = [
  p0,
  p1,
  p2,
  p3,
  p4,
  p5,
  p6,
  p7,
  p8,
  p9,
  p10,
  p11,
  p12,
  p13,
  p14,
  p15,
  p16,
  p17,
  p18,
  p19,
  p20,
  p21,
  p22,
  p23,
  p24,
  p25,
  p26,
  p27,
  p28,
  p29,
  p30,
  p31,
  p32,
  p33,
  p34,
  p35,
  p36,
  p37,
  p38,
  p39,
  p40,
  p41,
] as BlogPost[];

export function allPosts(): BlogPost[] {
  return [...POSTS].sort((a, b) => b.published.localeCompare(a.published) || a.slug.localeCompare(b.slug));
}

export function getPost(slug: string): BlogPost | undefined {
  return POSTS.find((p) => p.slug === slug);
}
