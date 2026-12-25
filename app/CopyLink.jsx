// A link to send in a text or another app. Relay keeps no copy of it. What stands inside is
// said once it was copied.
import { useRef, useState } from "react";
import * as I from "lucide-react";
export default function CopyLink({ label, link, children }) {
  const [copied, copy] = useState(false),
    field = useRef();
  return (
    <div className="quoteLink">
      <label>
        {label}
        <input
          ref={field}
          readOnly
          value={link}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <button
        type="button"
        onClick={async () => {
          field.current.select();
          try {
            await navigator.clipboard.writeText(link);
          } catch {
            // An old browser, or one that does not allow it.
            if (!document.execCommand("copy")) return;
          }
          copy(true);
        }}
      >
        {copied ? <I.Check /> : <I.Copy />}
        Copy link
      </button>
      <small role="status">{copied && children}</small>
    </div>
  );
}
