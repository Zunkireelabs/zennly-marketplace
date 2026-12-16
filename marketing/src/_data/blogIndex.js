// The blogs now live in src/content/business-blog/*.json and are rendered by Next.js. This only
// feeds the blog list into llms.txt and llms-full.txt.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..", "..", "src");
const DIR = path.join(ROOT, "content", "business-blog");

module.exports = function () {
  const order = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "business-blog", "order.json"), "utf8"));
  return fs.readdirSync(DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const p = JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8"));
      return { slug: f.slice(0, -5), title: p.h1, tag: p.category, read: p.readTime, datePublished: p.published, excerpt: p.excerpt, metaDescription: p.description };
    })
    .sort((a, b) => order.indexOf(a.slug) - order.indexOf(b.slug));
};
