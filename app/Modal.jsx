import { useEffect, useRef } from "react";
import * as I from "lucide-react";
export default function Modal({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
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
          <button aria-label="Close" onClick={close}>
            <I.X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
