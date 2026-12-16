# Adding a business blog (for people and for SuperRank)

Add **one file**: `src/content/business-blog/<url-of-the-blog>.json`. That is all. The design, the blog list,
the sitemap, the RSS feed and the Google schema come from it automatically. Do not add HTML pages or `.njk` files.

```json
{
  "title": "Nail salon software in Nepal | Zennly",
  "h1": "Nail salon software in Nepal: bookings, staff and payments",
  "description": "One or two sentences for Google, under 160 characters.",
  "published": "2026-12-16",
  "updated": "2026-12-16",
  "category": "Salon",
  "categoryAnchor": "salon",
  "readTime": "4 min read",
  "subtitle": "The line shown under the heading.",
  "excerpt": "The line shown on the blog list card.",
  "image": "/businesses/assets/images/feat-idx-staff.png",
  "imageAlt": "What the photo shows",
  "sidebarCta": { "heading": "Running a nail salon?", "text": "Book a 20-minute demo." },
  "bottomCta": { "heading": "Running a nail salon?", "text": "Book a 20-minute demo." },
  "body": "<p>First paragraph.</p>\n<h2>A section</h2>\n<p>Text with a <a href=\"/businesses/features/booking\">link</a>.</p>",
  "faq": [{ "question": "A question people search?", "answer": "A plain-text answer." }],
  "related": [{ "url": "/businesses/pricing", "label": "Pricing" }],
  "keepReading": []
}
```

Rules, checked by `npm test`:

- File name: lowercase letters, numbers and dashes. It becomes `zennly.io/businesses/blog/<name>`.
- Every field above is required except `keepReading` (and the optional `cardImage`). No extra fields.
- `body` may use only: `p h2 h3 ul ol li a strong em br blockquote`. No `script`, `style`, `div`, `img`, classes or inline styles.
- `image` is a path on the site or an `https://` URL.
- A file that breaks a rule fails the tests and is left off the site.

Content rules: the market is Nepal; no invented testimonials, quotes or results; pricing is a custom quote with no
setup fees (never "free to list"); if a fact is not on zennly.io/businesses, leave it out.
