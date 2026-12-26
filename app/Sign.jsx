import { LockKeyhole } from "lucide-react";
import { useEffect, useState as state } from "react";
import { cardName } from "./cards";
import { useWords } from "./useWords";
// After booking, the guest signs the rental agreement in SignuDoc's signing page,
// framed in the store. The frame says when they are done; the store then asks Relay
// to confirm the signature with SignuDoc, so the result never rests on the frame.
// SignuDoc only lets a page on Relay's address frame it, so a store that is itself shown
// inside another site emails it instead. On a store's own domain Relay does that by itself
// (agreements.mjs).
// Paying by card leads away from the store and back. What a guest still has to sign is
// remembered in this browser tab until they did.
const kept = (slug) => "sign-" + slug;
export const unsigned = (slug) =>
  JSON.parse(sessionStorage.getItem(kept(slug)) || "null");
// `primary` is whether signing is the main thing to do on the page.
export default function SignAgreement({ sign, primary = true }) {
  const our = useWords(),
    sentence = `Sign the ${our.booking} agreement`;
  const [url, show] = state("");
  const [done, finish] = state("");
  const framed = typeof window !== "undefined" && window.self !== window.top;
  const post = async (op) => {
    const r = await fetch("/agreement", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ op, ...sign }),
    });
    const result = await r.json();
    if (!r.ok) throw Error(result.error);
    return result;
  };
  useEffect(() => {
    sessionStorage.setItem(kept(sign.slug), JSON.stringify(sign));
  }, []);
  useEffect(() => {
    if (!url) return;
    const from = new URL(url).origin;
    const listen = async (event) => {
      if (event.origin !== from) return;
      const type = event.data?.type;
      if (type === "signudoc:signed") {
        show("");
        // SignuDoc seals the PDF just after the last signature; give it a moment.
        let r = {};
        for (let i = 0; i < 6 && r.status !== "signed"; i++) {
          if (i) await new Promise((done) => setTimeout(done, 1500));
          r = await post("signed").catch(() => ({}));
        }
        sessionStorage.removeItem(kept(sign.slug));
        finish(
          r.status === "signed"
            ? "Agreement signed. A copy is on its way by email."
            : "Thank you. Your signature is being recorded.",
        );
      } else if (type === "signudoc:declined") {
        show("");
        sessionStorage.removeItem(kept(sign.slug));
        finish("You declined the agreement. The store will be in touch.");
      } else if (type === "signudoc:error") {
        show("");
        alert("The signing page could not continue. Please try again.");
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [url]);
  if (done) return <p role="status">{done}</p>;
  if (url)
    // Full screen over the store: SignuDoc's signing page fits itself to the screen.
    return (
      <div
        role="dialog"
        aria-label={sentence}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 1000,
          display: "flex",
          flexDirection: "column",
          // Close is not under the clock or the camera of a phone, nor the page under its edges.
          padding:
            "env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)",
          background: "#fff",
        }}
      >
        <div className="row between" style={{ padding: "8px 16px" }}>
          <b>{our.Booking} agreement</b>
          <button onClick={() => show("")}>Close</button>
        </div>
        <iframe
          src={url}
          title={sentence}
          style={{ flex: 1, width: "100%", border: 0 }}
        />
      </div>
    );
  return (
    <button
      type="button"
      className={primary ? "primary" : ""}
      onClick={async () => {
        try {
          const r = await post(framed ? "email" : "embed");
          if (r.url) show(r.url);
          else finish(r.message);
        } catch (e) {
          alert(e.message);
        }
      }}
    >
      {sentence}
    </button>
  );
}
// Beside a card payment button. The page of Stripe, or the field of Square (`by`), takes the
// card, so this is true.
export const Secure = ({ store, by }) => (
  <small className="secure">
    <LockKeyhole size={16} />
    <span>
      Secure checkout by {cardName(by)}. {store} never sees your card number.
    </span>
  </small>
);
