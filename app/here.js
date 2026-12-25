// Which store this page is. Relay's own store pages say it in the address (?store=); on a
// store's own domain app/store/page.jsx says it. For the browser only: on the server one
// module serves every visitor at once.
export const here = { slug: "" };
// One more step for the phone's Back button, on the same page. Next.js puts its own state
// into whatever the page gives to pushState, and on the way back loads the whole page again
// for a state that lacks it. It leaves an empty one alone: null, or 0 to tell a step apart.
export const pushStep = (mark = null, url = location.href) =>
  History.prototype.pushState.call(history, mark, "", url);
// Another address for the page as it is. Next.js would write its own state a moment later, and
// by then over the step of a dialog that opened meanwhile.
export const renameStep = (url) =>
  History.prototype.replaceState.call(history, history.state, "", url);
// Whether a reload came back to the step of an open dialog (Modal.jsx). Asked here, before
// Next.js puts its own state over it, and keepStep() puts the mark back.
export const onStep = typeof window !== "undefined" && history.state === "";
export const keepStep = () =>
  History.prototype.replaceState.call(history, "", "");
export const storeSlug = () =>
  here.slug || new URLSearchParams(location.search).get("store") || "";
// Where the page reads its data and sends what is changed: a store page or the staff's.
export const endpoint = (pub) =>
  pub
    ? "/api?shop&store=" +
      encodeURIComponent(storeSlug()) +
      (new URLSearchParams(location.search).has("preview") ? "&preview" : "")
    : "/api";
// A store page asks for its data while its script is still on the way: `askEarly` is a small
// script inside the page, which the browser runs as soon as it reads it. `takeEarly` hands
// that answer over, once and only for the same address, and asks itself for any other.
export const askEarly = (own) =>
  `{const q=new URLSearchParams(location.search),s=${JSON.stringify(own || "").replace(/</g, "\\u003c")}||q.get("store");
if(s){const u="/api?shop&store="+encodeURIComponent(s)+(q.has("preview")?"&preview":""),r=fetch(u,{cache:"no-store"});
r.catch(()=>{});window.relayAsked=[u,r]}}`;
export const takeEarly = (url) => {
  const ask = () => fetch(url, { cache: "no-store" }),
    [early, answer] = window.relayAsked || [];
  window.relayAsked = null;
  return early === url ? answer.catch(ask) : ask();
};
