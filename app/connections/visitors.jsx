// The card for visitor stats. Nothing to set up: Relay prepares it by itself. The numbers are
// on the Visitors page.
import { useEffect } from "react";
import { Value } from "../DnsRecord";
export default function VisitorStats({ v, go, refresh }) {
  // The number was not there yet when the card was drawn.
  useEffect(() => {
    if (!v.late) return;
    const timer = setTimeout(refresh, 2000);
    return () => clearTimeout(timer);
  }, [v]);
  return (
    <>
      {v.asks === "law" && (
        <p>
          In your country Relay asks visitors first. Only people who allowed it
          on your store’s policies page are counted, so the numbers are low.
        </p>
      )}
      {v.asks === "unknown" && (
        <p>
          Relay does not know the country of your store, so it only counts
          people who allowed it on your store’s policies page. Write your
          country in English under Business, Business profile.
        </p>
      )}
      {v.ready && (
        <div className="row actions">
          <button
            type="button"
            className="primary"
            onClick={() => go("Visitors")}
          >
            Open Visitors
          </button>
        </div>
      )}
      <dl className="record words">
        <Value label="Words for your privacy notice" value={v.notice} />
      </dl>
      <small>
        This is an example. Ask your own adviser if you need more. Paste it
        under <a href="/console">Business</a>, Storefront, Customer policies.
      </small>
    </>
  );
}
