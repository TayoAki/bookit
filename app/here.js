// Which store this page is. Relay's own store pages say it in the address (?store=); on a
// store's own domain app/store/page.jsx says it. For the browser only: on the server one
// module serves every visitor at once.
export const here = { slug: "" };
export const storeSlug = () =>
  here.slug || new URLSearchParams(location.search).get("store") || "";
