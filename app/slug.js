// The address of a store, which is the end of the link to it: 3 to 40 lowercase letters, digits
// and hyphens.
export const isSlug = (v) => /^[a-z0-9][a-z0-9-]{2,39}$/.test(v);
// One made from the name of a business: "Zoë & Sons Rentals" is zoe-and-sons-rentals. A name
// without a letter or digit that fits gives "store".
export function slugFor(name) {
  const slug = String(name || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f'’]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return slug.length > 2 ? slug : [slug, "store"].filter(Boolean).join("-");
}
// The one after it for a business of the same name: rentals, rentals-2, rentals-3 …
export const nextSlug = (slug, n) =>
  n < 2 ? slug : slug.slice(0, 39 - String(n).length) + "-" + n;
