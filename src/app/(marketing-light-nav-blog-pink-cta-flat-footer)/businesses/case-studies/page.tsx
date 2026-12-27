import { GeneratedPage } from "@/components/marketing/generated-page";

const STORIES = [
  {
    href: "/businesses/case-study",
    tag: "Spa & Wellness",
    image: "/businesses/assets/images/nuad/massage-room.jpg",
    meta: "Lazimpat, Kathmandu &middot; 4 branches",
    title: "How Nuad Thai Spa runs four branches on Zennly",
    text: "39 therapists, 12 rooms and 194 services, with every branch in one place.",
  },
  {
    href: "/businesses/blog/sami-s-brow-and-lashes-case-study",
    tag: "Salon & Beauty",
    image: "/images/providers/sami-s-brow-and-lashes/hero-reception.webp",
    meta: "Lazimpat, Kathmandu &middot; 1 branch",
    title: "How Sami&rsquo;s Brow and Lashes takes bookings on one page",
    text: "Clients go from the studio&rsquo;s own website to its Zennly page, see the price and book.",
  },
];

// The blog's big-card layout (blog2-*).
const MAIN = `<style>.cs-list .blog2-fcard__img-wrap{position:absolute;inset:0;width:100%;height:100%}.cs-list .blog2-fcard__img{width:100%;height:100%;object-fit:cover}.cs-list .blog2-fcard__tag{z-index:1}</style>
<main class="pg-page blog2 cs-list">
  <header class="blog2-hero">
    <div class="blog2-hero__inner">
      <h1 class="blog2-hero__h1">Businesses running on <em>Zennly</em></h1>
      <p class="blog2-hero__sub">See how a four-branch spa and a single studio in Kathmandu use Zennly.</p>
      <div class="blog2-featured">
        <p class="blog2-featured__label">Case studies</p>
        <div class="blog2-featured__row">${STORIES.map(
          (s, i) => `
          <a href="${s.href}" class="blog2-fcard">
            <div class="blog2-fcard__media blog2-tone--${i}">
              <span class="blog2-fcard__tag">${s.tag.replace("&", "&amp;")}</span>
              <div class="blog2-fcard__img-wrap"><img src="${s.image}" alt="" class="blog2-fcard__img"></div>
            </div>
            <div class="blog2-fcard__body">
              <p class="blog2-fcard__meta">${s.meta}</p>
              <h2 class="blog2-fcard__title">${s.title}</h2>
              <p class="blog2-fcard__excerpt">${s.text}</p>
              <span class="blog2-fcard__btn">Read the story &rarr;</span>
            </div>
          </a>`
        ).join("")}
        </div>
      </div>
    </div>
  </header>
  <section class="bottom-cta" id="demo">
    <div class="bottom-cta__card bottom-cta__card--banner reveal">
      <h2 class="bottom-cta__h2">Want to see this running on your own branches?</h2>
      <p class="bottom-cta__sub">Book a 20-minute demo. We&rsquo;ll show you the same platform, configured around your business.</p>
      <a href="#try-free" class="bottom-cta__banner-btn" data-trial-open>Book a demo &#8599;</a>
    </div>
  </section>
</main>`;

export default function Page() {
  return (
    <GeneratedPage
      head={{
        title: "Case Studies: Spas & Salons in Nepal Running on Zennly",
        description: "How real businesses in Kathmandu use Zennly: Nuad Thai Spa across four branches, and Sami's Brow and Lashes with one studio.",
        path: "/case-studies",
      }}
      main={MAIN}
      tail=""
    />
  );
}
