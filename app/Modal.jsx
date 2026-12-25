import { useEffect, useLayoutEffect, useRef } from "react";
import * as I from "lucide-react";
import { pushStep, rest } from "./here";
import { ScreenHead } from "./parts";
// The dialogs that are open, the last one on top. Each has its own step in the browser's
// history, marked "", so Back closes the dialog and never the page below it.
const open = [];
let steps = 0,
  leaving = false,
  timer;
function settle() {
  clearTimeout(timer);
  // In a moment, as another dialog may open where this one closed.
  timer = setTimeout(() => {
    if (leaving) return;
    if (history.state !== "") steps = 0;
    // Going back a step must not scroll the page to where it was when the dialog opened: a
    // booking made in one shows its confirmation at the top.
    history.scrollRestoration = open.length ? "manual" : rest.scroll;
    for (; steps < open.length; steps++) pushStep("");
    // Steps of closed dialogs, also one that was left behind when the page went on to
    // another from inside a dialog.
    const spare = history.state === "" ? steps - open.length || +!steps : 0;
    if (!spare) return;
    steps = open.length;
    leaving = true;
    history.go(-spare);
  });
}
function went() {
  if (leaving) leaving = false;
  else if (open.length) {
    steps = history.state === "" ? steps - 1 : 0;
    if (steps < open.length) open.at(-1).leave();
  }
  settle();
}
// False when something is typed in the dialog on top and the person wants to keep it.
export const mayClose = () => !open.length || open.at(-1).may();
// What was typed is saved, so nobody is asked about it any more.
export const saved = () => open.forEach((v) => v.forget());

const fields = (box) =>
    [...box.querySelectorAll("form")]
      .flatMap((f) => [...f.elements])
      .filter(
        (el) =>
          !["submit", "button", "fieldset", "file"].includes(el.type) &&
          // What only looks for something in a list.
          !el.closest("[data-find]"),
      ),
  value = (el) =>
    ["checkbox", "radio"].includes(el.type) ? el.checked : el.value;
// With `typed`, closing asks first once something in a form of this dialog was changed. It is
// what the form keeps outside its fields, or "". `unsaved` says that it opened with text that
// was typed before, and `kept` that a reload brings the text back. A dialog that is a screen of
// its own draws its `head` itself, with the way out it is given.
export default function Modal({
  title,
  close,
  typed,
  unsaved,
  kept,
  className,
  head,
  aside,
  children,
}) {
  const ref = useRef(),
    first = useRef(null),
    used = useRef(false),
    outside = useRef(false),
    now = useRef();
  // How the dialog was before anybody used it. What the page fills in by itself until then
  // does not count.
  const look = () => {
    if (typed === undefined) return;
    first.current ??= { typed: JSON.stringify(typed), fields: new Map() };
    for (const el of fields(ref.current))
      if (!first.current.fields.has(el))
        first.current.fields.set(el, value(el));
  };
  const touch = () => {
    if (!used.current) first.current = null;
    used.current = true;
    look();
  };
  now.current = {
    look,
    changed: () =>
      typed !== undefined &&
      (!!unsaved ||
        (used.current &&
          !!first.current &&
          (first.current.typed !== JSON.stringify(typed) ||
            [...first.current.fields].some(
              ([el, v]) => el.isConnected && value(el) !== v,
            )))),
    forget: () => {
      first.current = null;
      typed = undefined;
    },
    may: () =>
      !now.current.changed() ||
      window.confirm("Close without saving? What you typed will be lost."),
    leave: () => now.current.may() && close(),
    kept,
  };
  // A layout effect ends while the dialog is still on the page. Closing it then puts the focus
  // back on what opened it.
  useLayoutEffect(() => {
    const el = ref.current,
      me = Object.fromEntries(
        ["may", "leave", "forget"].map((k) => [k, () => now.current[k]()]),
      );
    el.showModal();
    el.querySelector("[data-focus]")?.focus();
    window.addEventListener("popstate", went);
    open.push(me);
    settle();
    return () => {
      open.splice(open.indexOf(me), 1);
      settle();
      el.close();
    };
  }, []);
  useEffect(() => {
    const going = (e) =>
      !now.current.kept && now.current.changed() && e.preventDefault();
    window.addEventListener("beforeunload", going);
    // The focus that opening brings is not somebody's.
    used.current = false;
    now.current.look();
    return () => window.removeEventListener("beforeunload", going);
  }, []);
  const leave = () => now.current.leave();
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onPointerDownCapture={(e) => {
        outside.current = e.target === ref.current;
        touch();
      }}
      onInputCapture={() => (used.current = true)}
      onFocusCapture={touch}
      onKeyDownCapture={touch}
      // Escape is handled as a key, because a browser that has been refused a few times
      // closes the dialog by itself. If it is closed some other way, it comes back and asks.
      onKeyDown={(e) => {
        if (
          e.key !== "Escape" ||
          e.defaultPrevented ||
          e.nativeEvent.isComposing ||
          e.target.closest("dialog") !== ref.current
        )
          return;
        e.preventDefault();
        leave();
      }}
      onCancel={(e) => {
        // Also what a file input inside says when no file was chosen.
        if (e.target !== ref.current) return;
        e.preventDefault();
        leave();
      }}
      onClose={(e) => {
        if (e.target !== ref.current || ref.current.open) return;
        ref.current.showModal();
        leave();
      }}
      // Not when text is marked with the mouse and the button is let go beside the dialog.
      onClick={(e) => {
        if (e.target === ref.current && outside.current) leave();
      }}
    >
      <div>
        {head ? (
          head(leave)
        ) : aside === undefined ? (
          <div className="row between">
            <h2>{title}</h2>
            <button type="button" aria-label="Close" onClick={leave}>
              <I.X />
            </button>
          </div>
        ) : (
          <ScreenHead back={leave} title={title}>
            {aside}
          </ScreenHead>
        )}
        {children}
      </div>
    </dialog>
  );
}
