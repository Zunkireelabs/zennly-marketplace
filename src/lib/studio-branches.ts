/** Outlets that get their own page at /providers/<studio>/locations/<branch>, for local search. */
export type StudioBranch = {
  slug: string;
  /** The branch id in bookX, so Book opens with this outlet already picked. */
  id: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  image: string;
  /** The branch's own Google Business Profile on Maps. */
  googleUrl: string;
};

// shortcut: ids and phones copied from bookX on 2026-12-16, read from bookX if outlets start changing.
// Addresses match each branch's Google Business Profile. Photos are Nuad's own, from nuadthainepal.com.
const nuad = (slug: string, id: string, name: string, city: string, address: string, phone: string, photo: string, googleUrl: string) => ({
  slug, id, name, city, address, phone, googleUrl, image: `/images/providers/nuad-thai-spa/${photo}.jpg`,
});

export const studioBranches: Record<string, StudioBranch[]> = {
  "nuad-thai-spa": [
    nuad("lazimpat", "b0000000-0000-0000-0000-000000000001", "Lazimpat", "Kathmandu", "Panipokhari, Lazimpat, Kathmandu 44600, Nepal", "+977-1-4002808", "lazimpat", "https://maps.google.com/?cid=9829736622706163352"),
    nuad("thamel", "12c76ce0-5bc1-422a-a2bf-cd1927fc81cc", "Thamel", "Kathmandu", "Paryatan Marg, Thamel, Kathmandu, Nepal", "+977-1-4546789", "thamel", "https://maps.google.com/?cid=7859558375615818019"),
    nuad("sanepa", "0cdcc3e7-9e86-45f7-a282-6062b729d1e6", "Sanepa", "Lalitpur", "Kantu Hiti Marg, Sanepa, Lalitpur 44600, Nepal", "+977-1-5917921", "treatment-room", "https://maps.google.com/?cid=2712501116708151274"),
    nuad("bhaisepati", "68cff5e2-425a-4432-b8e1-6809d3639d50", "Bhaisepati", "Lalitpur", "Gokul Awas Rd, Bhaisepati, Lalitpur 44600, Nepal", "+977-1-5927970", "jacuzzi", "https://maps.google.com/?cid=16450732513272133484"),
  ],
};
