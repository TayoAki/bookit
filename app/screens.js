// A store is a few screens: Home, the list, one item, and on a phone a menu, with a bar at the
// bottom to change between them. This is what they stand on: whether the page is a phone's,
// which screen the address names, how one turns into the next, and where each was left.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { calm, pushStep, renameStep, rest } from "./here";
import { screenIn, screenUrl } from "./shop";

// As wide as the phone rules of style.css. A store inside another website keeps the page it
// has there: a second bar and screens of its own would fight with the site around it.
const PHONE = "(max-width: 720px)",
  watch = (fn) => {
    const wide = matchMedia(PHONE);
    wide.addEventListener("change", fn);
    return () => wide.removeEventListener("change", fn);
  };
export const usePhone = () =>
  useSyncExternalStore(
    watch,
    () => window.self === window.top && matchMedia(PHONE).matches,
    () => false,
  );

// Changes the page and lets the new screen come in: `way` is "fade", "in" from the right, or
// "down" for a dialog that goes, and "" at once. Not after the phone's own swipe back, which has moved the
// screen already, nor for somebody who wants less motion, nor in an older browser.
export function glide(way, fn, after) {
  const change = () => {
      flushSync(fn);
      after?.();
    },
    root = document.documentElement;
  if (
    !way ||
    !document.startViewTransition ||
    calm() ||
    window.event?.type === "popstate"
  )
    return change();
  // The dialog on top moves by itself, over the page that stays.
  const sheet =
    way === "down" && [...document.querySelectorAll("dialog[open]")].at(-1);
  if (sheet) sheet.style.viewTransitionName = "sheet";
  root.dataset.way = way;
  const { ready, finished } = document.startViewTransition(change);
  // It is left out when the window changes size meanwhile, or another one begins.
  ready.catch(() => {});
  finished.finally(() => root.dataset.way === way && delete root.dataset.way);
}

const keyOf = ({ view, category, item }) =>
    view + (category || item ? ":" + (category || item) : ""),
  kept = (slug) => "places-" + slug;
// The screen that is open, {view, category, item}, and `go(screen, {way, keep, instead})` to
// another one: `keep` to where it was left, and `instead` of this one, so that Back passes it
// over. `back(screen)` is the arrow at the top: a step back, or for whoever came by a link and
// has none here, that screen instead. `on` is whether the page is a store, `ready` whether
// there is something on it.
export function useScreens(on, ready, slug) {
  const [at, set] = useState(() =>
      typeof window === "undefined"
        ? { view: "home", category: "" }
        : screenIn(location.search),
    ),
    now = useRef(at),
    places = useRef({}),
    // How many steps back stay in the store, as far as this page knows.
    steps = useRef(0),
    // The category somebody last looked at: the tab leads back to it.
    last = useRef(at.category);
  now.current = at;
  if (at.view === "rentals") last.current = at.category;
  const leave = () => (places.current[keyOf(now.current)] = scrollY),
    go = (to, { way = "fade", keep, instead, with: also } = {}) => {
      const next = { view: "home", category: "", ...to };
      if (keyOf(next) === keyOf(now.current) && !also)
        return scrollTo({ top: 0, behavior: calm() ? "instant" : "smooth" });
      leave();
      const y = (keep && places.current[keyOf(next)]) || 0,
        url = screenUrl(location.href, next);
      if (!instead) steps.current++;
      if (instead) renameStep(url);
      // The step of a dialog that closes with this becomes the step of the screen. Now, and not
      // when the screen comes in: on a slow phone the dialog would be giving its step back just
      // then (Modal.jsx), and that would lead away from here.
      else if (history.state === "")
        History.prototype.replaceState.call(history, null, "", url);
      else pushStep(null, url);
      glide(
        way,
        () => {
          also?.();
          set(next);
        },
        () => scrollTo({ top: y, behavior: "instant" }),
      );
    },
    back = (to) =>
      steps.current > 0 ? history.back() : go(to, { way: "", instead: true });
  useEffect(() => {
    if (!on) return;
    const back = () => {
      const next = screenIn(location.search);
      if (keyOf(next) === keyOf(now.current)) return;
      steps.current = Math.max(0, steps.current - 1);
      leave();
      flushSync(() => set(next));
      scrollTo({ top: places.current[keyOf(next)] || 0, behavior: "instant" });
    };
    rest.scroll = history.scrollRestoration = "manual";
    addEventListener("popstate", back);
    return () => {
      rest.scroll = history.scrollRestoration = "auto";
      removeEventListener("popstate", back);
    };
  }, [on]);
  // A reload, or Back from another page, finds every screen where it was left.
  useLayoutEffect(() => {
    if (!on || !ready) return;
    const come = performance.getEntriesByType?.("navigation")[0]?.type,
      save = () => {
        leave();
        try {
          sessionStorage.setItem(
            kept(slug),
            JSON.stringify({ at: places.current, steps: steps.current }),
          );
        } catch {
          // Switched off in this browser. The screens then start at their top.
        }
      };
    try {
      if (come !== "navigate") {
        const was = JSON.parse(sessionStorage.getItem(kept(slug))) || {};
        places.current = was.at || {};
        steps.current = was.steps || 0;
      }
    } catch {}
    scrollTo({
      top: places.current[keyOf(now.current)] || 0,
      behavior: "instant",
    });
    addEventListener("pagehide", save);
    return () => removeEventListener("pagehide", save);
  }, [on, ready]);
  return { ...at, last: last.current, go, back };
}
