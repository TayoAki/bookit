import { useLayoutEffect, useRef } from "react";
import * as I from "lucide-react";
export default function Modal({ title, close, children }) {
  const ref = useRef();
  // A layout effect ends while the dialog is still on the page. Closing it then puts the focus
  // back on what opened it.
  useLayoutEffect(() => {
    const el = ref.current;
    el.showModal();
    el.querySelector("[data-focus]")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        // Also what a file input inside says when no file was chosen.
        if (e.target !== ref.current) return;
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <div className="row between">
          <h2>{title}</h2>
          <button type="button" aria-label="Close" onClick={close}>
            <I.X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
