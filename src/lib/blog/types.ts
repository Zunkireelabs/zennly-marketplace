export type BlogPost = {
  slug: string;
  title: string;
  description: string;
  h1: string;
  keyword: string;
  category: string;
  published: string;
  updated?: string;
  readMinutes: number;
  /** Cover photo: a path under public/ or an https:// URL. */
  image?: string;
  /** Direct answer shown in a box at the top; also what an AI answer engine can quote. */
  answer: string;
  intro: string[];
  sections: {
    h2: string;
    body: string[];
    bullets?: string[];
    table?: { head: string[]; rows: string[][] };
  }[];
  faq: { q: string; a: string }[];
  /** Zennly studio slugs this post links to. */
  studios: string[];
  related: string[];
  sources: { label: string; url: string }[];
};
