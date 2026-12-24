// What somebody changed in a form with many fields and did not save yet. Leaving asks first,
// saving sends only that, and what others save meanwhile shows up in all the other fields.
import { createContext, useContext, useEffect, useRef, useState } from "react";

const value = (el) => (el.type === "checkbox" ? el.checked : el.value),
  put = (el, v) => {
    if (el.type === "checkbox") el.checked = v;
    else el.value = v;
  },
  // What the page was given for a field. React leaves a select without that, so those say
  // it themselves (data-saved).
  given = (el) =>
    el.type === "checkbox"
      ? el.defaultChecked
      : el.tagName === "SELECT"
        ? (el.dataset.saved ?? el.value)
        : el.defaultValue,
  fields = (form) =>
    [...form.elements].filter((el) => el.name && el.type !== "file");
export const read = (form) =>
  Object.fromEntries(fields(form).map((el) => [el.name, value(el)]));
// {name: value} of the fields that are different from `was`. One that is gone is empty.
export const changes = (was, now) =>
  Object.fromEntries(
    [...new Set([...Object.keys(was), ...Object.keys(now)])]
      .filter((k) => was[k] !== now[k])
      .map((k) => [k, now[k] ?? ""]),
  );
export const mayLeave = (edits) =>
  !Object.keys(edits?.changed() || {}).length ||
  window.confirm(
    "Leave without saving? What you changed here is not saved yet.",
  );
// Asks before the browser leaves the page: another address, a reload or a closed tab.
export function useAsking(edits) {
  useEffect(() => {
    const ask = (e) =>
      Object.keys(edits.current?.changed() || {}).length && e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);
}
// True while what was just saved comes back: then the lists take over the saved values also
// where somebody typed (useNewer), because that is what was saved.
const Own = createContext({ current: false });
// The same whatever the order of the fields, and whether a number was typed or saved.
const alike = (v) =>
  JSON.stringify(v ?? null, (k, x) =>
    typeof x === "number"
      ? String(x)
      : x && typeof x === "object" && !Array.isArray(x)
        ? Object.fromEntries(Object.entries(x).sort())
        : x,
  );
// Settings saved from somewhere else while this form is open: it shows them, unless
// something was typed here. Otherwise saving anything on the page would put the old ones back.
export function useNewer(saved, value, load, set) {
  const own = useContext(Own),
    at = alike(saved),
    seen = useRef({ at, value: alike(value) });
  useEffect(() => {
    if (seen.current.at === at) return;
    const untouched = own.current || alike(value) === seen.current.value,
      next = load();
    seen.current = { at, value: alike(next) };
    if (untouched) set(next);
  }, [at]);
}

const reveal = (el) => el?.scrollIntoView({ block: "nearest" });
// The words of a field's label, or of the section a list is in.
function named(el) {
  const at =
    el.closest("label") || el.closest("details")?.querySelector("summary");
  return [...(at?.childNodes || [])]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.data)
    .join("")
    .trim();
}

// What a list in the settings shows, where that is not the setting of the same name.
const sources = {
    ...Object.fromEntries(
      ["startAddress", "startZip", "startLeave", "stopTime"].map((k) => [
        k,
        "start",
      ]),
    ),
    setupTime: "times",
    travelTime: "times",
    cleanTime: "times",
  },
  part = (d, name) => (name in d ? d[name] : d.settings[sources[name] || name]);

// Goes around the form of the settings. `saved` is what the server has, and `edits` a ref for
// the page: changed() is what to send, done() says that it was saved. `locked` is why
// somebody may only read them: all is switched off but what is marked data-free.
export default function Unsaved({ edits, saved, locked, children }) {
  const box = useRef(),
    was = useRef({}), // what the fields held, or null for one that is sent in any case
    own = useRef(false),
    before = useRef(saved),
    typed = useRef({}),
    kept = useRef({}),
    [round, settle] = useState(0),
    [both, mark] = useState([]);
  const form = () => box.current.querySelector("form");
  // Read before the page takes over newer settings: a field nobody typed in shows them by
  // itself, and would look changed afterwards.
  if (box.current && before.current !== saved)
    typed.current = own.current ? {} : changes(was.current, read(form()));
  useAsking(edits);
  useEffect(() => {
    if (locked)
      for (const el of form().elements)
        if (!el.closest("[data-free]")) el.disabled = true;
  });
  useEffect(() => {
    was.current = read(form());
    edits.current = {
      changed: () => changes(was.current, read(form())),
      done: () => (own.current = true),
    };
    return () => (edits.current = null);
  }, []);
  // Newer settings came in. What nobody touched here takes them over.
  useEffect(() => {
    if (before.current === saved) return;
    const mine = typed.current,
      shown = (from, name) => alike(part(from, name)),
      news = new Set();
    kept.current = Object.fromEntries(Object.keys(mine).map((k) => [k, null]));
    for (const el of fields(form())) {
      const { name } = el,
        now = given(el),
        // A list keeps its own values and looks after them itself (useNewer).
        list = now === value(el),
        // Said before, and nothing was decided since.
        told = "both" in el.dataset;
      delete el.dataset.both;
      if (!(name in mine)) {
        if (!list) put(el, now);
        continue;
      }
      if (!list) kept.current[name] = now;
      if (
        told ||
        (list
          ? shown(before.current, name) !== shown(saved, name)
          : now !== was.current[name])
      ) {
        el.dataset.both = "";
        news.add(named(el));
      }
    }
    before.current = saved;
    mark([...news]);
    settle((n) => n + 1);
  }, [saved]);
  // The lists have taken theirs over by now.
  useEffect(() => {
    if (!round) return;
    was.current = { ...read(form()), ...kept.current };
    own.current = false;
  }, [round]);
  return (
    <Own.Provider value={own}>
      <div className="fields" ref={box}>
        {locked && <p>{locked}</p>}
        {children}
        {both.length > 0 && (
          <p role="status" className="danger" ref={reveal}>
            Somebody else changed this too: {both.join(", ")}. Saving keeps what
            is here now.
          </p>
        )}
      </div>
    </Own.Provider>
  );
}
